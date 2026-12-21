"""Perspective fitting against hand-traced silhouette samples. Each coordinate
in traces.json is a pair of three-digit pixel positions on a 500 x 300 grid.
Restore the original aspect ratio before measuring any distances.
"""
from pathlib import Path
import sys,os,json,math
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['MKL_NUM_THREADS']='1'
import numpy as np
from numba import njit
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from compare import ROOT,OUT,mesh,basis,project
from functools import lru_cache
work=ROOT/'node_modules/keel36'
data={Path(e['src']).stem:e for e in json.loads((ROOT/'models/reference-photos.json').read_text())}
data.update({r["key"]:r for r in json.loads((ROOT/"tools/frames.json").read_text())})
trace=json.loads((ROOT/'tools/traces.json').read_text())
@njit(cache=True,nogil=True)
def contour(v,edges,step):
    # Extremal edge intersections along both scan families, with vertex interpolation.
    # A cropped photograph can span many more scan lines than the visible
    # portion. Preserve both axes even when the subject runs off the frame.
    ranges=np.max(v[:,0])-np.min(v[:,0])+np.max(v[:,1])-np.min(v[:,1])
    cloud=np.empty((2*(math.ceil(ranges/step)+6),5))
    count=0
    for ax in range(2):
        other=1-ax
        start=int(math.floor(v[:,ax].min()/step))
        end=int(math.ceil(v[:,ax].max()/step))
        low=np.full(end-start+1,1e9)
        high=-low
        idx=np.empty((end-start+1,2),np.int32)
        for i in range(len(edges)):
            a,b=edges[i]
            x,y=v[a,ax]/step-start,v[b,ax]/step-start
            j=int(math.ceil(min(x,y)))
            last=int(math.floor(max(x,y)))
            if j>last or x==y:continue
            u=v[a,other]
            delta=(v[b,other]-u)/(y-x)
            for k in range(j,last+1):
                f=u+(k-x)*delta
                if f<low[k]:
                    low[k]=f;idx[k,0]=i
                if f>high[k]:
                    high[k]=f;idx[k,1]=i
        for sign in range(2):
            for k in range(len(low)):
                if high[k]==-1e9:continue
                a,b=edges[idx[k,sign]]
                x=(k+start)*step
                cloud[count,ax]=x
                cloud[count,other]=low[k] if sign==0 else high[k]
                cloud[count,2]=a;cloud[count,3]=b
                cloud[count,4]=(x-v[a,ax])/(v[b,ax]-v[a,ax])
                count+=1
    return cloud[:count].copy()

@lru_cache(maxsize=12)
def model(boat):
    v,e=mesh(boat,Path(os.environ.get("KEEL_SOURCE_MODELS", ROOT/'models')))
    verts,idx=np.unique(v,axis=0,return_inverse=True)
    edges=np.sort(idx.ravel()[e],axis=1)
    edges=np.unique(edges,axis=0).astype('i')
    return verts,edges

def read(key):
    info=data[key]; w,h=info['dimensions']
    az,el,bank,dist,*args=trace[key]
    picks=[]; box=None
    for pt in args:
        if pt.startswith('~'):box=list(map(float,pt[1:].split(',')));continue
        if len(pt)!=6:raise ValueError((key,pt))
        picks.append([float(pt[:3]),float(pt[3:])*h/w*5/3])
    return info['boat'],np.array(picks),box,(az,el,bank,dist)

def closest(verts,e,p,pts,step):
    screen=project(p,verts)
    cloud=contour(screen,e,step)
    err,idx=cKDTree(cloud[:,:2]).query(pts)
    pair=cloud[idx,2:4].astype(int)
    # Interpolate positions in 3D with the perspective divide accounted for.
    inv=1-verts[pair]@(basis(p)[2,[0,2,1]]*[1,1,-1])*p[4]
    t=cloud[idx,4:]
    alpha=t*inv[:,0:1]/(inv[:,1:2]*(1-t)+t*inv[:,0:1])
    q=verts[pair[:,0]]*(1-alpha)+verts[pair[:,1]]*alpha
    return err,cloud,cloud[idx,:2],q

def camera(key,v,pts,box,init):
    az,el,bank,dist=init
    length=np.ptp(v[:,2])
    left,right=box[:2] if box else (pts[:,0].min(),pts[:,0].max())
    p=np.array([az,el,bank,1.,1/(length*dist),0.,0.])
    xy=project(p,v)
    p[3]=(right-left)/np.ptp(xy[:,0])
    p[5]=left-xy[:,0].min()*p[3]
    p[6]=(box[2] if box and len(box)>2 else pts[:,1].min())-xy[:,1].min()*p[3]
    # Keep the camera on the photographed side of the hull and use a
    # conservative distance range for telephoto footage.
    da=22 if abs(az)>12 and abs(az)<168 else 11
    s=right-left
    # In a banked turn, camera elevation is relative to the boat's deck.
    # Allow for steep banking and oblique drone shots, on both mesh versions.
    racing=data[key]['boat'] in ('pwc','f1','b24','unlimited')
    tilt=32 if racing else 18 if dist>5 else 24
    roll=23 if racing else 18 if dist>5 else 22
    margin=np.array([da*1.35,tilt,roll,p[3]*.4,1,.28*s,.32*s])
    # The Sea-Doo side view has visible extremities. Spray masks most of
    # the keel, which otherwise lets the camera magnify the boat off-frame.
    if key=='pwc-094':
        margin[3]=p[3]*.085
        margin[5]=.075*s
    lo=p-margin;hi=p+margin
    lo[4]=.001/length if dist>5 else p[4]*.42
    hi[4]=min(1.48/length,(.206/length if dist>5 else p[4]*1.61))
    return p,lo,hi

def fit(key,folder,seed=None):
    boat,pts,box,init=read(key)
    verts,e=model(boat)
    span=float(np.ptp(pts,axis=0).max())
    p0,lo,hi=camera(key,verts,pts,box,init)
    tol=span/100
    def refine(p,n,power):
        best=(1e9,p)
        step=min(.5,tol*.19) if power else min(1.25,tol*.5)
        for it in range(n):
            err,_,xy,hit=closest(verts,e,p,pts,step)
            value=(np.mean(err**6)**(1/6) if power else np.mean(np.sqrt(err**2+tol**2)))
            if value<best[0]:best=value,p
            delta=xy-pts
            normal=delta/np.maximum(err[:,None],.01)
            def residual(a):
                xy=project(a,hit)
                ds=xy-pts
                along=(ds*normal).sum(axis=1)/tol
                d=along*(.42+along**2)**.88 if power else along/(1+(along/2)**2)**.25
                return np.r_[d, .17*ds.ravel()/tol, (a-p0)/(hi-lo)*(.52 if power else 1.8)]
            nextp=least_squares(residual,p,bounds=(lo,hi),x_scale='jac',max_nfev=12).x
            change=(nextp-p)/(hi-lo)
            if np.linalg.norm(change)<.00025:break
            p=p+(nextp-p)*min(.88,.16/max(1e-8,np.linalg.norm(change)))
        return best
    start=p0 if seed is None else np.clip(seed,lo,hi)
    guesses=[start]
    if seed is None:
        for da in [-.29,.29]:
            a=np.clip(start+(hi-lo)*[da,0,0,0,0,0,0],lo,hi)
            xy=project(a,verts)
            left,right=box[:2] if box else (pts[:,0].min(),pts[:,0].max())
            a[3]=np.clip(a[3]*(right-left)/np.ptp(xy[:,0]),lo[3],hi[3])
            xy=project(a,verts)
            a[5:]+=np.array([left,pts[:,1].min()])-xy.min(axis=0)
            guesses.append(np.clip(a,lo,hi))
    candidate=min([refine(a,16,False) for a in guesses],key=lambda t:t[0])[1]
    result=refine(candidate,16,True)
    p=result[1]
    if seed is not None:
        alt=refine(start,12,True)
        if alt[0]<result[0]:p=alt[1]
    errors,cloud,match,hit=closest(verts,e,p,pts,min(.22,tol*.07))
    worst=errors.max()/tol
    w=data[key]['dimensions'][0]
    ratio=w/500
    line=lambda a:','.join('%.2f'%(x*ratio) for x in a)
    svg='<path d="'+' '.join('M'+line(q[:2])+'h.15' for q in cloud[::3])+'" fill="none" stroke="#06fbea" stroke-width="%.2f" stroke-linecap="round"/>'%(ratio*1.65)
    for pt,err in zip(pts,errors):
        svg+='<circle cx="%.2f" cy="%.2f" r="%.2f" fill="%s"/>'%(* (pt*ratio),3*ratio,'#a8fa36' if err<=tol else '#f11d3c')
    info="%.2f%%"%worst
    rec=dict(key=key,boat=boat,span=span,pose=p.tolist(),points=pts.tolist(),match=match.tolist(),err=(errors/tol).tolist(),worst=worst,info=info,svg=svg)
    (folder/(key+'.json')).write_text(json.dumps(rec))
    print('%s %.2f avg %.2f'%(key,worst,np.mean(errors/tol)),np.round(p[:3],1),round(1./(np.ptp(verts[:,2])*p[4]),1),flush=True)

if __name__=='__main__':
    import concurrent.futures
    folder=work/'fits';folder.mkdir(exist_ok=True,parents=True)
    def run(key):
        seed=folder/(key+'.json')
        fit(key,folder,json.loads(seed.read_text())['pose'] if '--resume' in sys.argv and seed.exists() else None)
    keys=[key for key in trace if len(sys.argv)==1 or key in sys.argv or data[key]['boat'] in sys.argv or 'all' in sys.argv]
    for b in {data[k]['boat'] for k in keys}:model(b)
    with concurrent.futures.ThreadPoolExecutor(9) as pool:list(pool.map(run,keys))
