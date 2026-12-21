"""Refine a single smooth, symmetric model across the complete photo set.

Run on the uncorrected exported meshes. Writes proposals to the work folder.
Final acceptance uses audit.py and the Blender exports, never the trial mesh.
"""
import json,sys
from pathlib import Path
from bundle import ROOT,work,read,parallel,model,closest,project,jac,camera,np
from fairing import reshape,local_weights,correct
from compare import mesh
from scipy.spatial import cKDTree
import gzip,struct
from scipy import sparse
sys.path.insert(0,str(work/'deps'))
import clarabel

def load(file):
    return file.read_text(encoding="utf-8")

def cameras(name,v,cage,ledger):
    controls={a[1]:a for a in json.loads(load(ROOT/'tools/views.json'))}
    views=[]
    for row in ledger:
        if row['boat']!=name or row['kind']=='Detail':continue
        k=row['key']
        p=np.array(row['pose'])
        span=row['span']
        points=np.array(row['points'])
        if k in controls:
            _,_,rect,_,guess,bounds,marks,_=controls[k]
            anchors=reshape(np.array([m[1:4] for m in marks],float),cage)
            width,top,_=rect
            f=500/width
            margin=np.array([*bounds[:3],guess[3]*.48,1,span/f*.36,span/f*.36])
            lo=np.array(guess)-margin
            hi=np.array(guess)+margin
            for z,inv in ((lo,bounds[3]),(hi,bounds[4])):
                z[4]=inv
                z[6]+=top
                z[[3,5,6]]*=f
        else:
            anchors=np.empty((0,3))
            _,_,box,init=read(k)
            _,lo,hi=camera(k,v,points,box,init)
        # Limit the pose changes to the neighbourhood of the registered view.
        units=np.array([4,4,3,p[3]*.09,.055/np.ptp(v[:,2]),span*.055,span*.055])
        lo=np.maximum(p-units*1.6,np.minimum(p,lo))
        hi=np.minimum(p+units*1.6,np.maximum(p,hi))
        views.append((k,points,p,units,lo,hi,span*.01,anchors,row['worst']))
    return views

def base_model(name,folder,cage):
    """First correction on the saved base mesh, including rigid assemblies.
    Attach moving parts to their origin instead of warping wheel and gauges.
    """
    v,edges=mesh(name,folder)
    with gzip.open(folder/(name+'.gz')) as f:
        info=json.loads(f.read(struct.unpack('<I',f.read(4))[0]))
    origins=v.copy()
    offset=0
    for rig,_,n,_ in info['parts']:
        if rig not in ('Hull','Scuttle'):
            origins[offset:offset+n]=info['pivots'][rig][0]
        offset+=n
    assert offset==len(v)
    unique,index=np.unique(np.column_stack([v,origins]),axis=0,return_inverse=True)
    edges=np.unique(np.sort(index.ravel()[edges],axis=1),axis=0).astype('i')
    rest=unique[:,3:]
    moved=correct(rest,cage['correction']) if 'correction' in cage else rest
    vertices=unique[:,:3]+(moved-rest)
    return vertices,edges,moved

def bending(shape,keel=1.):
    """Second differences of displacement along longitudinal battens.
    A smooth deck, stripe or keel must not acquire ripples between samples.
    """
    half,low,high,bow,stern=shape['extent']
    rails=np.array([[x,y,z] for x in np.linspace(0,half,4)
                    for y in np.linspace(low,high,6) for z in np.linspace(bow,stern,21)])
    basis,move=local_weights(rails,shape)
    H=np.zeros((basis.shape[1]*3,)*2)
    for axis,weight in enumerate([.35,1.,.24]):
        field=(basis*move[:,axis,None]).reshape(24,21,-1)
        bend=np.diff(field,2,axis=1).reshape(24*19,-1)/(.005*(stern-bow))
        if axis==1 and keel>1:
            # Prefer a fair run below the gunwale. The upper half can
            # change more rapidly at the windscreen, cowl and cockpit.
            bend*=np.tile(np.repeat([keel,keel,keel,1.,1.,1.],19),4)[:,None]**.5
        H[axis::3,axis::3]=weight*(bend.T@bend)
    return H

def solve(name,ledger,cage,iterations,scale=1.,prior=None,detail=False,base=None,fair=0.,reach=1.68,old=None,keel=1.):
    if base:
        v,e,origins=base_model(name,base,cage)
    else:
        v,e=model(name)
        origins=v
    spec=cameras(name,v,cage,ledger)
    half=abs(v[:,0]).max()
    low,bow=v[:,1:].min(axis=0)
    high,stern=v[:,1:].max(axis=0)
    height=high-low
    length=stern-bow
    radius=np.array([.50*half,.29*height,.115*length])*scale
    travel=np.minimum([half*.065,height*.047,length*.011],[.099,.089,.105])*scale
    if fair:
        radius*=[1.06,1.1,reach]
    if old:
        # Keep the distribution of contacts but start with a single field
        # approximating both earlier layers. Fit the finish in one pass.
        radius*=[.82,.74,1.]
        travel*=1.33
    if detail:
        radius*=.63
        travel*=.54
    def contacts(i):
        _,pts,p,unit,lo,hi,tol,anchors,_=spec[i]
        return closest(v,e,p,pts[:len(pts)-len(anchors)],min(.185,.042*tol))[3]
    samples=np.vstack(parallel(contacts,range(len(spec)))+[s[7] for s in spec])
    samples[:,0]=abs(samples[:,0])
    # Farthest point sampling keeps a uniform spacing in the local metric.
    centres=[]
    distances=np.full(len(samples),np.inf)
    while len(centres)<146 and distances.max()>.58**2:
        c=samples[distances.argmax()]
        centres.append(c)
        distances=np.minimum(distances,(((samples-c)/radius)**2).sum(axis=1))
    shape=dict(extent=[half,low,high,bow,stern],centres=np.array(centres).round(7).tolist(),radius=radius.tolist(),travel=travel.tolist())
    if prior:
        shape=prior['shape']
        centres=shape['centres']
        radius=np.asarray(shape['radius'])
    field,amp=local_weights(origins,shape)
    field[field<1.e-7]=0
    field=sparse.csr_matrix(field)
    nc=len(centres)*3
    count=len(spec)
    n=nc+count*7
    z=np.zeros(n)
    if prior:z[:nc]=np.ravel(shape["offsets"])
    if old:
        a0=origins[::4]
        goal=a0
        for layer in old:goal=correct(goal,layer)
        field0,amp0=local_weights(a0,shape)
        for j in range(3):
            M=field0*amp0[:,j,None]
            z[j:nc:3]=np.clip(np.linalg.solve(M.T@M+.003*np.eye(len(centres)),M.T@(goal-a0)[:,j]),-1,1)
    start_z=z.copy() if not old else np.zeros(n)
    bound=np.array([a[8] for a in spec])
    is_control=np.array([len(a[7])>0 for a in spec])
    # Gradients of neighbouring sections share a mild smoothness penalty.
    a=np.stack(centres)/radius
    delta=np.linalg.norm(a[:,None]-a[None,:],axis=2)
    adj=np.exp(-delta**2*1.75)
    adj[delta>1.36]=0
    lap=np.kron(np.diag(adj.sum(1))-adj,np.eye(3))
    curve=bending(shape,keel) if fair else None
    low=np.r_[np.full(nc,-1.),np.hstack([(s[4]-s[2])/s[3] for s in spec])]
    high=np.r_[np.full(nc,1.),np.hstack([(s[5]-s[2])/s[3] for s in spec])]
    def evaluate(i):
        k,pts,p0,unit,lo,hi,tol,anchors,peak=spec[i]
        start=nc+7*i
        p=p0+z[start:start+7]*unit
        _,_,xy,hit=closest(current,e,p,pts[:len(pts)-len(anchors)],min(.185,tol*.042))
        if len(anchors):
            M,S=local_weights(anchors,shape)
            dots=anchors+(M@coef)*S
            hit=np.vstack([hit,dots])
            xy=np.vstack([xy,project(p,dots)])
        diff=(xy-pts)/tol
        dist=np.linalg.norm(diff,axis=1)
        J,D=jac(p,hit)
        base=hit
        for _ in range(2):
            M,S=local_weights(base,shape)
            base=hit-(M@coef)*S
        if tree is not None:
            # At a moving fitting use the pivot's displacement derivative.
            nearest=tree.query(hit)[1]
            attached=rigid[nearest]
            if len(anchors):attached[-len(anchors):]=False
            base[attached]=origins[nearest[attached]]
        M,S=local_weights(base,shape)
        tensor=np.zeros((len(pts),2,n))
        tensor[:,:,:nc]=(M[:,None,:,None]*(D*S[:,None,:])[:,:,None,:]).reshape(len(pts),2,nc)/tol
        tensor[:,:,start:start+7]=J*unit/tol
        normal=diff/np.maximum(dist[:,None],.003)
        A=np.einsum('ijk,ij->ik',tensor,normal)
        return A,dist,tensor.reshape(-1,n),diff.ravel(),p
    best=None
    rigid=np.any(v!=origins,axis=1)
    for step in range(iterations+1):
        coef=z[:nc].reshape(-1,3)
        current=v+(field@coef)*amp
        tree=cKDTree(current) if np.any(rigid) else None
        rows=parallel(evaluate,range(count))
        peaks=np.array([max(r[1]) for r in rows])
        mean=np.mean(np.hstack([r[1] for r in rows]))
        regressed=((bound<=1)&(peaks>1)).sum()
        loss=np.mean(peaks)+.29*np.maximum(peaks-.985,0).sum()+.29*mean+.31*max(peaks)
        loss+=.39*(peaks>1).sum()+1.2*regressed+8*max(0,max(peaks[is_control])-.97)
        loss+=1.95*max(0.,max(peaks)-max(bound))+.15*np.maximum(peaks-bound,0.).sum()
        if fair:loss+=.005*fair*z[:nc]@curve@z[:nc]
        score=(peaks<=1).sum()
        if step%6==0 or step==iterations:
            print(name,step,score,'/',count,'worst %.4f, mean %.4f, control %.4f'%(max(peaks),mean,max(peaks[is_control])),flush=True)
        if best is None or loss<best[0]:
            best=(loss,coef.copy(),[r[-1].tolist() for r in rows],peaks.copy(),mean)
        if step==iterations:break
        # The linearisation bounds the largest residual in each view.
        # Extra variables penalise errors above the per-view tolerance.
        D=np.vstack([r[0] for r in rows])
        d=np.hstack([r[1] for r in rows])
        idx=np.repeat(np.arange(count),[len(r[1]) for r in rows])
        pose=np.eye(count)[idx]
        H=np.vstack([r[2] for r in rows])
        u=np.concatenate([r[3] for r in rows])
        D[np.abs(D)<.00025]=0
        H[np.abs(H)<.00025]=0
        A=sparse.csr_matrix(D)
        B=sparse.csr_matrix(pose)
        Z=sparse.eye(count)
        I=sparse.eye(n)
        constraints=sparse.bmat([[A,-B,None],[-A,-B,None],[I,None,None],[-I,None,None],
                                  [None,Z,-Z],[None,None,-Z]],format='csc')
        limits=np.where(is_control,.907,.932 if step<iterations*.7 else .961)
        radius_step=.44 if step<iterations*.55 else .22
        if base and not fair:
            # Stay near a verified export. Keep the harder views bounded
            # while resolving marginal misses without a change of topology.
            limits=np.where(is_control,.942,np.where(bound<1.32,.977,bound*.996))
            radius_step=.18 if step<iterations*.68 else .085
        rhs=np.r_[-d,d,np.minimum(radius_step,high-z),np.minimum(radius_step,z-low),limits,np.zeros(count)]
        # Penalise large shape changes and constrain the motion per iteration.
        reg=np.diag(np.r_[np.full(nc,.010),np.tile([.05,.05,.06,.02,.01,.025,.025],count)])
        reg[:nc,:nc]+=.012*lap
        if fair:reg[:nc,:nc]+=fair*curve
        cost=reg+.007*(H.T@H)+.11*np.eye(n)
        goal=np.where(is_control,10.,np.where(bound<=1,4.,1.+.95*np.exp(-((peaks-1.10)/.25)**2)))
        goal+=1.9*(peaks/peaks.max())**7
        goal+=np.clip(2*(peaks-bound),0.,1.6)
        if prior or detail:
            goal+=np.where(bound<=1.,5.,4.*np.exp(-((bound-1.11)/.17)**2))
        if detail:
            goal+=np.where(bound<=1.17,6.,0.)
        if fair:
            goal+=np.where(bound<=1,6.,0.)
        if base and not fair:
            goal=np.where(is_control,22.,np.where(bound<=1.,13.,np.where(bound<1.32,6.,2.8)))
            goal[bound.argmax()]+=6.
        q=np.r_[reg@(z-start_z)+.0025*H.T@u,np.full(count,.074),goal*2.]
        G=sparse.block_diag((sparse.csc_matrix(np.triu(cost)),sparse.eye(2*count)*.0001),format='csc')
        opts=clarabel.DefaultSettings()
        opts.verbose=False
        opts.max_threads=1
        opts.max_iter=60
        opts.tol_gap_abs=opts.tol_gap_rel=opts.tol_feas=2.e-6
        res=clarabel.DefaultSolver(G,q,constraints,rhs,[clarabel.NonnegativeConeT(len(rhs))],opts).solve()
        if 'Solved' not in str(res.status):raise RuntimeError(res.status)
        z+=np.clip(np.asarray(res.x[:n]),low-z,high-z)*(.54 if step<iterations*.7 else .24)
    _,coef,poses,peaks,mean=best
    print(name,'best',int((peaks<=1).sum()),'peak %.4f mean %.4f controls %.4f'%(max(peaks),mean,max(peaks[is_control])),'mm',np.round(np.max(np.abs((field@coef)*amp),axis=0)*1e3),flush=True)
    shape['offsets']=coef.round(7).tolist()
    return dict(shape=shape,pose={s[0]:p for s,p in zip(spec,poses)},peaks=peaks.tolist())

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('boats',nargs='+')
    parser.add_argument('--steps',type=int,default=25)
    parser.add_argument('--scale',type=float,default=1.)
    parser.add_argument('--poses',type=Path,help='Contour measurements after hand modelling')
    parser.add_argument('--resume',type=Path,help='Continue a previous fit on its uncorrected meshes')
    parser.add_argument('--detail',action='store_true',help='Use smaller radii and shorter travel on a corrected model')
    parser.add_argument('--refine-detail',action='store_true',help='Refine existing detail field on --base meshes from before either correction')
    parser.add_argument('--keel',type=float,default=1.,help='Bending penalty multiplier below deck')
    parser.add_argument('--merge',action='store_true',help='Project both corrections onto a single fair field before fitting')
    parser.add_argument('--reach',type=float,default=1.68,help='Longitudinal radius multiplier for fairing')
    parser.add_argument('--fair',type=float,default=0.,help='Longitudinal bending penalty for fitting from uncorrected meshes')
    parser.add_argument('--base',type=Path,help='Folder with the uncorrected exported meshes')
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    ledger=json.loads(load(ROOT/'models/photo-checks.json'))['views']
    sections=json.loads(load(ROOT/'tools/sections.json'))
    if (args.resume or args.refine_detail) and not args.base:parser.error('Provide --base')
    if args.refine_detail and (args.detail or args.resume):parser.error('Use --refine-detail alone with --base')
    if args.base:
        import os
        os.environ['KEEL_SOURCE_MODELS']=str(args.base)
    if args.poses:
        for r in ledger:
            file=args.poses/(r['key']+'.json')
            if file.exists() and r['kind']=='Contour':
                obs=json.loads(load(file))
                r.update(pose=obs['pose'],worst=obs['worst'])
    for boat in args.boats:
        prior=json.loads(load(args.resume/(boat+'.json'))) if args.resume else None
        old=[sections[boat][stage] for stage in ('correction','detail')] if args.merge else None
        if not args.refine_detail:
            sections[boat].pop('detail',None)
            if not args.detail:sections[boat].pop('correction',None)
        if prior:
            for view in ledger:
                if view['boat']==boat and view['kind']=='Control':
                    view['pose']=prior['pose'][view['key']]
        if args.refine_detail:
            prior=dict(shape=sections[boat].pop('detail'))
        r=solve(boat,ledger,sections[boat],args.steps,args.scale,None if args.detail else prior,
                args.detail,args.base if args.refine_detail or args.fair else None,args.fair,args.reach,old,args.keel)
        (args.out/(boat+'.json')).write_text(json.dumps(r))
