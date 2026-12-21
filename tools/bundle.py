"""Bundle the traced outlines against a single symmetric shape per boat."""
from multiview import *
import concurrent.futures
def jac(p,hit):
    # Derivative of projected fixed 3D correspondences.
    local=hit[:,[0,2,1]]*[1,-1,1]
    eye=basis(p)
    v=local@eye.T
    z=1-v[:,2]*p[4]
    screen=v[:,:2]*[p[3],-p[3]]/z[:,None]
    J=np.zeros((len(hit),2,7))
    J[:,:,3]=screen/p[3]
    J[:,:,4]=screen*(v[:,2]/z)[:,None]
    J[:,0,5]=J[:,1,6]=1
    proj=np.zeros((len(hit),2,3))
    proj[:,0,0]=p[3]/z
    proj[:,1,1]=-p[3]/z
    proj[:,:,2]=screen*p[4]/z[:,None]
    for i in range(3):
        q=p.copy()
        q[i]+=.0001
        dv=local@((basis(q)-eye)*1e4).T
        J[:,:,i]=(proj@dv[:,:,None])[:,:,0]
    return J,(proj@eye)[:,:,[0,2,1]]*[1,1,-1]

def solve_pose(key,v,e,seed=None,tries=3):
    boat,pts,box,init=read(key)
    p0,lo,hi=camera(key,v,pts,box,init)
    span=max(np.ptp(pts,axis=0))
    tol=span/100
    centre=(lo+hi)/2
    delta=(hi-lo)/2
    rng=np.random.default_rng(998)
    best=1.e10,None
    for i in range(tries+(seed is not None)):
        if i==0 and seed is not None:p=np.clip(seed,lo,hi)
        else:
            p=p0.copy()
            if i>(seed is not None):
                p[:3]+=rng.uniform(-1,1,3)*delta[:3]*[.85,.56,.45]
                p[4]=rng.uniform(lo[4],hi[4])
            q=project(p,v)
            size=max(np.ptp(q,axis=0))
            if not box and np.ptp(q[:,1])>np.ptp(q[:,0]):p[3]*=span/size
            elif not box:p[3]*=np.ptp(pts[:,0])/np.ptp(q[:,0])
            p[3]=np.clip(p[3],lo[3],hi[3])
            q=project(p,v)
            p[5]+=(box[0] if box else pts[:,0].min())-q[:,0].min()
            p[6]+=(box[2] if box and len(box)>2 else pts[:,1].min())-q[:,1].min()
            p=np.clip(p,lo,hi)
        reg=np.array([.78,.74,.87,.38,.20,.43,.48])
        for j in range(40):
            step=tol*(.17 if j<17 else .062)
            err,_,xy,hit=closest(v,e,p,pts,step)
            err/=tol
            merit=err.max()*.80+np.mean(err)*.2
            if merit<best[0]:best=merit,p
            if j==16 and (merit>best[0]*2.05 or merit>7 and merit>best[0]*1.3):break
            if j==29 and merit>best[0]*1.3:break
            J,_=jac(p,hit)
            J*=delta/tol
            r=(xy-pts)/tol
            u=r/(err[:,None]+.00001)
            Jn=(J*u[:,:,None]).sum(1)
            w=(np.maximum(err,.22)/max(.7,err.max()))**(0 if j<12 else 1.6 if j<22 else 3.75)
            w=.03+.97*w/np.sqrt(np.mean(w*w))
            H=Jn.T@(w[:,None]*Jn)
            b=Jn.T@(w*err)
            strength=1 if j<18 else .25
            x=(p-p0)/delta
            H+=np.diag(reg**2*strength)+(.029 if j<14 else .003)*J.reshape(-1,7).T@J.reshape(-1,7)
            b+=x*reg**2*strength
            for _ in range(5):
                inc=-np.linalg.solve(H,b)
                trial=p+inc*delta
                lock=np.where((trial<lo-1e-7)|(trial>hi+1e-7))[0]
                if not len(lock):break
                fix=(np.clip(trial,lo,hi)-p)/delta
                b+=H[:,lock]@fix[lock]
                H[lock,:]=0;H[:,lock]=0;H[lock,lock]=1
                b[lock]=-fix[lock]
            p=np.clip(p+inc*delta*min(.79 if j<18 else .45 if j<28 else .22,.55/max(.001,np.linalg.norm(inc))),lo,hi)
    return best[1]

def evaluate(key,v,e,p,folder):
    boat,pts,box,init=read(key)
    span=max(np.ptp(pts,axis=0))
    err,cloud,match,hit=closest(v,e,p,pts,min(.185,span*.00042))
    err*=100/span
    rec=dict(key=key,boat=boat,span=span,pose=p.tolist(),points=pts.tolist(),match=match.tolist(),err=err.tolist(),worst=float(err.max()))
    (folder/(key+'.json')).write_text(json.dumps(rec))
    return rec

def parallel(fn,keys):
    with concurrent.futures.ThreadPoolExecutor(10) as pool:return list(pool.map(fn,keys))
def optimize(boat,source,folder,tries=5):
    v,e=model(boat)
    keys=[key for key in trace if data[key]['boat']==boat]
    def run(key):
        seed=source/(key+'.json')
        seed=json.loads(seed.read_text())['pose'] if seed.exists() else None
        p=solve_pose(key,v,e,seed,tries)
        return evaluate(key,v,e,p,folder)
    a=parallel(run,keys)
    print(boat,len(a),sum(d['worst']<=1 for d in a),'mean %.3f'%np.mean([f for d in a for f in d['err']]),'worst',sorted([(round(d['worst'],2),d['key']) for d in a])[-3:],flush=True)

if __name__=='__main__':
    out=work/sys.argv[1]
    out.mkdir(parents=True,exist_ok=True)
    for boat in sys.argv[4:] or list(dict.fromkeys([data[key]['boat'] for key in trace])):
        optimize(boat,work/sys.argv[2],out,int(sys.argv[3]))
