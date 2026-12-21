from bundle import *
from scipy import sparse
sys.path.insert(0,str(work/'deps'))
import clarabel

def refine(k,folder):
    v,e=model(data[k]['boat'])
    _,pts,box,init=read(k)
    tol=max(np.ptp(pts,axis=0))*.01
    p0,lo,hi=camera(k,v,pts,box,init)
    delta=(hi-lo)*.5
    start=json.loads((folder/(k+'.json')).read_text())
    p=np.asarray(start['pose'])
    best=np.inf,None
    for j in range(25):
        err,_,xy,hit=closest(v,e,p,pts,min(.185,tol*.042))
        d=err/tol
        merit=d.max()+.025*d.mean()
        if merit<best[0]:best=merit,p
        if d.max()<.85:break
        J,_=jac(p,hit)
        J*=delta/tol
        r=(xy-pts)/tol
        normal=r/np.maximum(d[:,None],1.e-6)
        A=(J*normal[:,:,None]).sum(1)
        M=np.vstack([np.column_stack([np.vstack([A,-A]),-np.ones(2*len(d))]), np.eye(8)[:7],-np.eye(8)[:7]])
        cap=.09 if j<12 else .03
        rhs=np.r_[-d,d,np.minimum(cap,(hi-p)/delta),np.minimum(cap,(p-lo)/delta)]
        G=np.eye(8)*.00001
        G[:7,:7]+=.017*J.reshape(-1,7).T@J.reshape(-1,7)+np.eye(7)*.4
        opts=clarabel.DefaultSettings()
        opts.verbose=False
        opts.max_threads=1
        sol=clarabel.DefaultSolver(sparse.csc_matrix(np.triu(G)),np.eye(8)[-1],sparse.csc_matrix(M),rhs,[clarabel.NonnegativeConeT(len(rhs))],opts).solve()
        if 'Solved' not in str(sol.status):break
        p=np.clip(p+np.array(sol.x[:7])*delta*(.65 if j<12 else .3),lo,hi)
    return evaluate(k,v,e,best[1],folder)
if __name__=='__main__':
    folder=work/sys.argv[1]
    if sys.argv[1]=='baseline':os.environ['KEEL_SOURCE_MODELS']=str(work/'initial')
    for boat in sys.argv[2:] or list(dict.fromkeys([data[key]['boat'] for key in trace])):
        model(boat)
        rows=parallel(lambda k:refine(k,folder),[k for k in trace if data[k]['boat']==boat])
        print(boat,len(rows),sum(d['worst']<=1 for d in rows),'peak %.3f'%max(x['worst'] for x in rows),flush=True)
