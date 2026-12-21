"""Reduce joint contour error using damped camera and loft updates.
Run after bundle.py on the original (unfaired) meshes, before baking.
"""
from bundle import *
from fairing import weights,reshape
from scipy import sparse
sys.path.insert(0,str(work/'deps'))
import clarabel
def adapt(boat,steps):
    v,e=model(boat)
    keys=[key for key in trace if data[key]['boat']==boat]
    records=[json.loads((work/('virtual' if tight else 'post' if resume else 'baseline')/(k+'.json')).read_text()) for k in keys]
    extent=[abs(v[:,0]).max(),v[:,1].min(),v[:,1].max(),v[:,2].min(),v[:,2].max()]
    if fine:
        C=np.array(prior[boat]['trim']['offsets'],dtype=float) if retune else np.zeros((156,3))
    else:
        C=np.array(sections[boat]['offsets'],dtype=float) if resume else np.zeros((72,3))
    start_C=C.copy()
    mask,scale=weights(v,extent,fine)
    spec=[]
    for r in records:
        k=r['key']
        _,pts,box,init=read(k)
        p0,lo,hi=camera(k,v,pts,box,init)
        p=np.array(r['pose'])
        spec.append([k,p,pts,r['span']*.01,(hi-lo)/2,lo,hi,p.copy(),None,False])
    controls=json.loads((OUT/'poses.json').read_text())
    marks=json.loads((ROOT/'tools/views.json').read_text())
    for s,r in zip(marks,controls):
        if r['boat']!=boat:continue
        p=np.array(r['pose'])
        anchors=np.array([m[1:4] for m in s[6]])
        if fine:anchors=reshape(anchors.astype(float),sections[boat])
        pts=np.array([u[1] for u in r['outline']['samples']]+[m[4:6] for m in s[6]])
        d=np.array([2,2,1,p[3]*.04,.02/extent[-1],r['span']*.02,r['span']*.02])
        spec.append([r['photo'],p,pts,r['span']*.01,d,p-d,p+d,p.copy(),anchors,True])
    a0=C.size
    n=a0+7*len(spec)
    def compute(i):
        key,p,pts,tol,delta,lo,hi,initial,marks,priority=spec[i]
        m=len(marks) if priority else 0
        err,_,xy,hit=closest(current,e,p,pts[:len(pts)-m],min(.135,tol*.029))
        if m:
            dots=reshape(marks,dict(extent=extent,offsets=C,fine=fine))
            hit=np.vstack([hit,dots])
            xy=np.vstack([xy,project(p,dots)])
        res=(xy-pts)/tol
        dist=np.linalg.norm(res,axis=1)
        J,D=jac(p,hit)
        base,s=weights(hit,extent,fine)
        # One set of geometry unknowns across every camera in this group.
        tensor=np.zeros((len(pts),2,n))
        tensor[:,:,:a0]=(base[:,None,:,None]*((D/tol)*s[:,None,:])[:,:,None,:]).reshape(len(pts),2,a0)
        tensor[:,:,a0+i*7:a0+i*7+7]=J*delta/tol
        normal=res/np.maximum(dist[:,None],.02)
        A=(tensor*normal[:,:,None]).sum(1)
        # Penalize excursions at or beyond 1%, cap influence of
        # ambiguous or heavily distorted outlines, retain all observations.
        wt=np.ones(len(pts))*.67
        if m:wt[-m:]=1
        return (np.vstack([A,(tensor*wt[:,None,None]).reshape(-1,n)]),
                np.r_[dist,(res*wt[:,None]).ravel()],dist)
    penalty=np.ones(n)*.60
    penalty[:a0]=.68
    penalty[a0:]=np.tile([1.32,1.5,1.3,1.2,.46,1.4,1.4],len(spec))
    # Keep neighbouring stations fair even where individual images disagree.
    basis_grid=np.eye(a0).reshape(2,6 if fine else 4,13 if fine else 9,3,a0)
    second=np.diff(basis_grid,n=2,axis=2).reshape(-1,a0)
    regularizer=.039*(second.T@second)
    if fine:
        # Keep the second pass gentle at longitudinal rails and shoulders.
        vertical=np.diff(basis_grid,n=2,axis=1).reshape(-1,a0)
        regularizer+=.052*(second.T@second)+.014*(vertical.T@vertical)
    best=None
    for j in range(steps+1):
        current=v+(mask@C)*scale
        parts=parallel(compute,range(len(spec)))
        A=np.vstack([r[0] for r in parts])
        residual=np.hstack([r[1] for r in parts])
        obs=parts[:len(keys)]
        mean=np.mean(np.hstack([r[2] for r in obs]))
        peak=max(max(r[2]) for r in parts[len(keys):])
        passed=sum(max(r[2])<=1 for r in obs)
        if j==0 or j%5==0:print(boat,j,'pass',passed,'average %.4f, controls %.4f'%(mean,peak),flush=True)
        peaks=np.array([max(r[2]) for r in obs])
        loss=peaks.mean()+.17*mean+.36*np.maximum(peaks-.985,0).mean()+.17*(1-passed/len(keys))+.038*max(peaks)+3*max(0,peak-.96)
        if retune:
            # Prefer reducing the maximum error while preserving good views.
            loss+=.6*max(peaks)+.09*sum((v['worst']<=1 and err>1) for err,v in zip(peaks,records))
        if best is None or loss<best[0]:
            best=(loss,C.copy(),[r[1].copy() for r in spec],passed)
        if j==steps:break
        x=np.r_[C.ravel(),np.hstack([(r[1]-r[7])/r[4] for r in spec])]
        lower=np.r_[np.full(a0,-1),np.hstack([(r[5]-r[7])/r[4] for r in spec])]-x
        upper=np.r_[np.full(a0,1),np.hstack([(r[6]-r[7])/r[4] for r in spec])]-x
        count=len(spec)
        # One nonnegative worst-error variable per view. Give every view
        # pressure to reduce its actual peak, including outlying views.
        # Extra penalty for crossing the 1% threshold in any one of them.
        rows=[]; rhs=[]
        for i,(A_i,r_i,dist_i) in enumerate(parts):
            k=len(dist_i)
            g=np.zeros((2*k,n+2*count))
            g[:k,:n]=A_i[:k]
            g[k:,:n]=-A_i[:k]
            g[:,n+i]=-1
            rows.append(g);rhs.append(np.r_[-dist_i,dist_i])
        edges=np.eye(n+2*count)
        rows.extend([edges[:n],-edges[:n],-edges[n+count:],edges[n:n+count]-edges[n+count:]])
        rhs.extend([upper,-lower,np.zeros(count),np.full(count,.96 if tight else .846 if resume else .881)])
        M=np.vstack(rows)
        M[abs(M)<.00015]=0
        # Quadratic trust region in image space stabilizes the linearization.
        G=np.diag(np.r_[.117*penalty**2,np.ones(count)*.13,np.full(count,1.e-5)])
        G[:n,:n]+=.018*(A.T@A)
        view_weight=np.array([.78 if r[0].startswith(('lv-','rx-')) else 1. for r in spec])
        if resume or fine:
            # Prioritize the near misses without ignoring the hardest views.
            for i,r in enumerate(records):
                view_weight[i]*=1+.8*math.exp(-((r['worst']-1.11)/.34)**2)
        if retune:
            # Put additional weight on the few remaining high errors.
            for i,r in enumerate(records):
                view_weight[i]*=1+4.*(peaks[i]/max(peaks))**6
                if r['worst']<=1. and peaks[i]>.96:view_weight[i]*=3.
        view_weight[len(keys):]=4.6
        q=np.r_[.061*x*penalty**2+.005*A.T@residual,.185*view_weight,view_weight*(1.38 if j<9 else 2.67)]
        q[:a0]+=regularizer@x[:a0]
        if tight:
            # Final pass uses the current smooth stations as the rest shape.
            q[:a0]-=regularizer@start_C.ravel()+.061*start_C.ravel()*penalty[:a0]**2
            q[n:n+count]=.032*view_weight
            q[n+count:]=4.*view_weight
            G[:a0,:a0]+=np.eye(a0)*.06
        G[:a0,:a0]+=regularizer
        opts=clarabel.DefaultSettings()
        opts.verbose=False
        opts.max_iter=50
        opts.max_threads=1
        opts.tol_gap_abs=opts.tol_gap_rel=opts.tol_feas=1.e-5
        solver=clarabel.DefaultSolver(sparse.csc_matrix(np.triu(G)),q,sparse.csc_matrix(M),np.hstack(rhs),[clarabel.NonnegativeConeT(len(M))],opts)
        sol=solver.solve()
        if 'Solved' not in str(sol.status):raise ValueError(sol.status)
        dx=np.clip(np.asarray(sol.x[:n]),lower,upper)*(.44 if j<steps*.64 else .23)
        C+=dx[:a0].reshape(C.shape)
        for i,r in enumerate(spec):
            r[1]+=dx[a0+i*7:a0+i*7+7]*r[4]
    _,C,poses,passed=best
    print(boat,"selected",passed,flush=True)
    current=v+(mask@C)*scale
    for k,p in zip(keys,poses):evaluate(k,current,e,p,work/'trial')
    dif=current-v
    print('peak offset (mm)',np.round(abs(dif).max(axis=0)*1e3),flush=True)
    result=dict(extent=extent,offsets=C.round(6).tolist())
    if fine:return dict(sections[boat],trim=dict(result,fine=True))
    return result
if __name__=='__main__':
    tight='--peak' in sys.argv
    if tight:sys.argv.remove('--peak')
    retune='--retune' in sys.argv or tight
    if retune:
        if '--retune' in sys.argv:sys.argv.remove('--retune')
        prior=json.loads((work/'retuned.json' if tight else ROOT/'tools/sections.json').read_text())
        os.environ['KEEL_SOURCE_MODELS']=str(work/'verified/models')
    fine='--fine' in sys.argv or retune
    if '--fine' in sys.argv:sys.argv.remove('--fine')
    resume='--resume' in sys.argv or fine
    if resume and not fine:
        sys.argv.remove('--resume')
        os.environ['KEEL_SOURCE_MODELS']=str(work/'initial')
    (work/'trial').mkdir(exist_ok=True)
    out=work/('fine.json' if fine else 'sections.json')
    src=ROOT/'tools/sections.json' if fine else out
    sections=json.loads(src.read_text()) if src.exists() else {}
    if retune:
        sections={k:{'extent':r['extent'],'offsets':r['offsets']} for k,r in prior.items()}
        out=work/('peak.json' if tight else 'retuned.json')
    if fine and any('trim' in v for v in sections.values()):
        raise SystemExit('Run --fine on meshes with only the first pass applied')
    for boat in sys.argv[2:] or list(dict.fromkeys([data[key]['boat'] for key in trace])):
        sections[boat]=adapt(boat,int(sys.argv[1]))
        out.write_text(json.dumps(sections))
