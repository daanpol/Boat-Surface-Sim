"""Fit perspective cameras to hand-picked features. All scene units are metres.
Run python tools/compare.py after baking. Requires numpy, scipy.
"""
from pathlib import Path
import math, gzip, struct, json, sys
import numpy as np
from scipy.optimize import least_squares, minimize
from scipy.spatial.transform import Rotation
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'References/KEEL35'
def mesh(boat,directory=ROOT/'models'):
    vertices,faces=[],[]
    offset=0
    with gzip.open(directory/(boat+'.gz')) as f:
        meta=json.loads(f.read(struct.unpack('<I',f.read(4))[0]))
        for rig,mat,n,k in meta['parts']:
            v=np.frombuffer(f.read(12*n),'<f4').reshape(-1,3)
            f.read(6*n)
            wide=n>65535
            tri=np.frombuffer(f.read(k*(4 if wide else 2)),'<u4' if wide else '<u2').astype('i').reshape(-1,3)
            origin,tilt,yaw=meta['pivots'][rig]
            vertices.append(Rotation.from_euler('xy',[tilt,yaw]).apply(v)+origin)
            faces.append(tri+offset)
            offset+=n
    f=np.vstack(faces)
    return np.vstack(vertices),np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])

def basis(p):
    az,el,bank=np.radians(p[:3])
    direction=np.array([math.cos(el)*math.sin(az),math.cos(el)*math.cos(az),math.sin(el)])
    right=np.array([-math.cos(az),math.sin(az),0])
    up=np.cross(direction,right)
    return np.array([math.cos(bank)*right+math.sin(bank)*up,math.cos(bank)*up-math.sin(bank)*right,direction])

def project(p,pts):
    local=pts[:,[0,2,1]]*[1,-1,1]@basis(p).T
    return local[:,:2]*[p[3],-p[3]]/(1-local[:,2:]*p[4])+p[5:]

def silhouette(edges,positions,lines):
    # Find the exterior of the projected triangles at half-pixel intervals.
    # A nearest outline distance handles sloping surfaces and round corners.
    cloud=[]; hits=[]
    for axis in (0,1):
        xa,xb=(positions[edges[:,i],axis] for i in (0,1))
        lo=np.ceil(2*np.minimum(xa,xb)).astype(int)
        hi=np.ceil(2*np.maximum(xa,xb)).astype(int)
        # Shared and duplicate edges do not affect the exterior.
        idx=np.repeat(np.arange(len(lo)),hi-lo)
        j=lo[idx]+np.arange(len(idx))-(np.cumsum(hi-lo)-(hi-lo))[idx]
        t=(j*.5-xa[idx])/(xb[idx]-xa[idx])
        y=positions[edges[idx,0],1-axis]*(1-t)+positions[edges[idx,1],1-axis]*t
        for sign in (-1,1):
            bound=np.full(np.ptp(j)+1,-np.inf)
            np.maximum.at(bound,j-j.min(),sign*y)
            active=np.flatnonzero(bound[j-j.min()]==sign*y)
            at=np.flatnonzero(np.isfinite(bound))
            best=active[np.unique(j[active],return_index=True)[1]]
            hits.append(np.column_stack((edges[idx[best]],t[best])))
            cloud.append(np.column_stack(((at+j.min())*.5,bound[at]*sign))[:,::1-2*axis])
    boundary=np.vstack(cloud)
    hits=np.vstack(hits)
    samples=[]
    for where,coordinates in lines.items():
        for xy in coordinates:
            nearest=np.argmin(((boundary-xy)**2).sum(axis=1))
            samples.append([where,xy,boundary[nearest].tolist(),hits[nearest]])
    return samples

def solve(spec,seed=None):
    boat,photo,rect,span,guess,bounds,marks,outline=spec
    verts,edges=mesh(boat)
    initial=np.asarray(guess,dtype=float)
    from fairing import afterbody
    pts=afterbody(np.array([a[1:4] for a in marks],dtype=float),
                  json.loads((ROOT/'tools/sections.json').read_text())[boat])
    obs=np.array([a[4:6] for a in marks])
    margin=np.array([*bounds[:3],guess[3]*.48,1,span*.36,span*.36])
    lower=initial-margin; upper=initial+margin
    lower[4]=bounds[3]; upper[4]=bounds[4]
    def residual(p):
        return (project(p,pts)-obs).ravel()
    p=least_squares(residual,initial,bounds=(lower,upper),x_scale='jac',max_nfev=700).x
    # Alternate correspondence and camera refinement. Weight high residuals
    # more heavily and minimise normal error of contour points. Keep the
    # model rigid and the 3-D landmarks fixed throughout the fit.
    best=(np.inf,p)
    if seed is not None:
        # Stored poses use the full photo, scaled to 500 px wide.
        w,dy,_=rect
        hint=np.asarray(seed,dtype=float).copy()
        hint[[3,5,6]]*=w/500
        hint[6]-=dy
        hint=np.clip(hint,lower,upper)
        crosses=silhouette(edges,project(hint,verts),outline)
        peak=max(np.linalg.norm(np.subtract(a,b)) for _,a,b,_ in crosses)
        best=max(peak,np.linalg.norm(project(hint,pts)-obs,axis=1).max()),hint
    for it in range(10):
        crosses=silhouette(edges,project(p,verts),outline)
        target=np.array([row[1] for row in crosses])
        seen=np.array([row[2] for row in crosses])
        peak=max(np.linalg.norm(seen-target,axis=1).max(),np.linalg.norm(project(p,pts)-obs,axis=1).max())
        if peak<best[0]:best=peak,p
        if best[0]<=span*.0096:break
        exponent=.76 if it<4 else 1.6 if it<7 else 2.8
        filters=seen-target
        normals=filters/np.maximum(np.linalg.norm(filters,axis=1,keepdims=True),.01)
        hits=np.array([row[3] for row in crosses])
        lines=verts[hits[:,:2].astype(int)]
        a=hits[:,2,None]
        def joint(x):
            xy=project(x,lines.reshape(-1,3)).reshape(-1,2,2)
            dist=((xy[:,0]*(1-a)+xy[:,1]*a-target)*normals).sum(axis=1)
            offset=project(x,pts)-obs
            scale=(.2+(np.linalg.norm(offset,axis=1)/(span*.01))**2)**exponent
            return np.r_[(offset*scale[:,None]).ravel(),dist*(.2+(dist/(span*.01))**2)**exponent]
        p=least_squares(joint,p,bounds=(lower,upper),x_scale='jac',max_nfev=120).x
    # Minimise the worst distance directly when the weighted fit stalls.
    # Hold the 3D contacts fixed during a short step, then project the full
    # mesh again. Always retain the best actual outline, including fittings.
    p=best[1]
    units=np.array([1.,1.,.5,p[3]*.01,.003,span*.01,span*.01])
    for step in range(11):
        if best[0]<=span*.0097:break
        crosses=silhouette(edges,project(p,verts),outline)
        target=np.vstack(([r[1] for r in crosses],obs))
        seen=np.vstack(([r[2] for r in crosses],project(p,pts)))
        peak=np.linalg.norm(seen-target,axis=1).max()
        if peak<best[0]:best=peak,p
        if step==10 or peak<=span*.0097:break
        hits=np.array([r[3] for r in crosses])
        ends=verts[hits[:,:2].astype(int)]
        z=1-(ends[:,:,[0,2,1]]*[1,-1,1]@basis(p)[2])*p[4]
        t=hits[:,2]
        t=t*z[:,0]/(z[:,1]*(1-t)+z[:,0]*t)
        anchors=np.vstack([ends[:,0]+(ends[:,1]-ends[:,0])*t[:,None],pts])
        def constraints(d):
            delta=(project(p+units*d[:-1],anchors)-target)/(span*.01)
            return d[-1]**2-np.sum(delta**2,axis=1)
        radius=.25 if step<5 else .08
        bounds=list(zip(np.maximum(-radius,(lower-p)/units),np.minimum(radius,(upper-p)/units)))+[(0,None)]
        result=minimize(lambda d:d[-1]+.0001*np.sum(d[:-1]**2),np.r_[np.zeros(7),peak/(span*.01)],
                        method='SLSQP',bounds=bounds,constraints={'type':'ineq','fun':constraints},
                        options={'maxiter':80,'ftol':1.e-9})
        if not result.success:break
        p=p+units*result.x[:-1]*.9
    p=best[1]
    data=[[m[0],m[4:6],q.tolist()] for m,q in zip(marks,project(p,pts))]
    lines=[x[:3] for x in silhouette(edges,project(p,verts),outline)]
    print(boat,photo, np.round(p,4),'tolerance',round(span*.01,2))
    results={}
    for category,samples in [('fittings',data),('outline',lines)]:
        delta=np.array([np.subtract(b,a) for name,a,b in samples])
        err=np.linalg.norm(delta,axis=1)
        results[category]=dict(maximum=max(err)*100/span,passed=int(np.count_nonzero(err<=span*.01)),samples=samples)
        print(category,'%d/%d'%(results[category]['passed'],len(samples)),round(max(err)*100/span,2),'%', ' '.join('%s:%+d,%+d'%(m[0] if category=='fittings' else m[0][0]+str(m[1][0]),round(d[0]),round(d[1])) for m,d in zip(samples,delta) if np.linalg.norm(d)>span*.006))
    return dict(boat=boat,photo=photo,rect=rect,span=span,pose=p.tolist(),basis=basis(p).tolist(),**results)

if __name__=='__main__':
    specs=json.loads((ROOT/'tools/views.json').read_text())
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('boats',nargs='*')
    parser.add_argument('--report',action='store_true',help='Record all residuals even when there are missed samples')
    parser.add_argument('--seeds',type=Path,help='Candidate camera poses from local_fit.py')
    args=parser.parse_args()
    ledger=ROOT/'models/photo-checks.json'
    seeds={r['key']:r['pose'] for r in json.loads(ledger.read_text())['views']} if ledger.exists() else {}
    selected=[s for s in specs if not args.boats or s[0] in args.boats]
    if not selected:raise SystemExit("No matching views")
    if args.seeds:
        for boat in {s[0] for s in selected}:
            seeds.update(json.loads((args.seeds/(boat+'.json')).read_text())['pose'])
    fits=[solve(s,seeds.get(s[1])) for s in selected]
    if not args.boats:
        OUT.mkdir(exist_ok=True,parents=True)
        (OUT/'poses.json').write_text(json.dumps(fits,indent=2))
    results=[fit[k] for fit in fits for k in ('outline','fittings')]
    samples=sum(len(r['samples']) for r in results)
    passed=sum(r['passed'] for r in results)
    print(f"{passed}/{samples} within 1% in {len(fits)} fitted views")
    if passed!=samples and not args.report:raise SystemExit("Outside photo tolerance")
