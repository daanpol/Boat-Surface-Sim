"""Second stage: marks, spans and smooth mirrored curves together. ba.json in, ba.json out."""
import sys; ARG=sys.argv[1:]; sys.argv=['ba.py','-q','-r']
src=open('ba.py').read(); src=src[:src.index("def jac(p):")]; exec(src)
from obs import keel,chine,s1,s1t,s2,sheer
from scipy.interpolate import BSpline
CU={'keel':(keel,-5.80,5.75,14,(None,.02)),'chine':(chine,-5.80,6.037,14,(.03,.01)),'s1':(s1,-5.45,5.95,13,(.03,.01)),'s1t':(s1t,-5.45,5.95,13,(.03,.01)),'s2':(s2,-4.8,-.2,8,(.03,.01)),'sheer':(sheer,-5.75,6.25,14,(.01,.01))}
start=json.load(open('lines.json'))
blocks=[]; pc=[]; at=0
for nm,(ob,a,b,n,st) in CU.items():
    kn=np.r_[[a]*3,np.linspace(a,b,n-2),[b]*3]; zs=np.linspace(a,b,220); M=np.stack([BSpline(kn,np.eye(n)[i],3)(zs) for i in range(n)],1)
    if nm in start: P=np.array(start[nm]); f=lambda i:np.interp(zs,P[:,2],P[:,i])
    else: f=lambda i:(np.interp(zs,[-5.75,-4,-2.2,-.3,3.5,6.2],[.28,.88,1.12,1.18,1.18,1.15]),np.interp(zs,[-6,-2,0,3,6.2],[1.6,1.68,1.66,1.52,1.33]))[i]
    dims=[1] if st[0] is None else [0,1]
    c=[np.linalg.lstsq(M,f(i),rcond=None)[0] for i in dims]
    O_=[]
    for k,s,q in ob:
        q=q[::max(1,int(18/np.median(np.linalg.norm(np.diff(q,axis=0),axis=1))))]; O_.append((keys.index(k),s,q))
    blocks.append((nm,O_,zs,M,dims,n,st,at)); pc+=c; at+=n*len(dims)
pc=np.concatenate(pc); n0=len(p); p=np.r_[p,pc]
FIX={'chine':[(6.037,'tb'),(-5.80,'stemA')],'s1':[(5.946,'sc')],'s1t':[(5.956,'su')],'keel':[(5.749,'kt')],'sheer':[(6.25,'corner')]}
def curves(p,want=None):
    C,X,g=unpack(p[:n0]); r=[]; out={}
    Rm=Ro.from_rotvec(C[:,:3]).as_matrix()
    for nm,O_,zs,M,dims,n,st,at in blocks:
        c=p[n0+at:n0+at+n*len(dims)].reshape(len(dims),n); v=M@c.T
        P=np.stack([np.zeros(len(zs)) if len(dims)==1 else v[:,0],v[:,-1],zs],1); out[nm]=P
        for k,s,q in O_:
            d=(P*[s,1,1]-C[k,3:6])@Rm[k].T; uv_=d[:,:2]/d[:,2:]*np.exp(C[k,6])+half[k]+C[k,7:9]*100
            a_,ab=uv_[:-1],np.diff(uv_,axis=0); dd=q[:,None]-a_[None]; t=np.clip((dd*ab).sum(-1)/np.maximum((ab*ab).sum(-1),1e-9),0,1)
            e=dd-ab*t[...,None]; i=(e**2).sum(-1).argmin(1); j=np.arange(len(q)); nr=np.stack([-ab[i,1],ab[i,0]],1); nr/=np.maximum(np.linalg.norm(nr,axis=1,keepdims=True),1e-9)
            w=(e[j,i]*nr).sum(1); w=np.where(((i==0)&(t[j,i]==0))|((i==len(ab)-1)&(t[j,i]==1)),0,w)
            if want is not None: want.append((nm,keys[k][-3:],s,np.sqrt((w**2).mean())))
            r.append(np.sign(w)*np.sqrt(2*4*(np.sqrt(1+(w/2)**2)-1))*.6)       # neighbours are not independent: weight .6
        S_=[st[1]] if len(dims)==1 else list(st)
        r.append((np.diff(c,3,axis=1)*np.array(S_)[:,None]).ravel()*1e3)
        if nm in FIX:
            for z,m in FIX[nm]:
                i=np.abs(zs-z).argmin(); tg=X[ix[m]]; q=P[i]-tg
                if nm=='sheer': q=[q[0]]
                elif nm=='keel': q=[q[1]]
                else: q=q[:2]
                r.append(np.array(q)*(150 if nm!='keel' else 60))
    return np.concatenate(r),out
def full(p): return np.r_[resid(p[:n0]),curves(p)[0]]
def jac2(p):
    r=full(p); J=np.zeros((len(r),len(p))); h=1e-6
    for v in range(len(p)):
        q=p.copy(); q[v]+=h; J[:,v]=(full(q)-r)/h
    return J
sol=least_squares(full,p,jac=jac2,x_scale='jac',max_nfev=40,ftol=1e-6,xtol=1e-7)
C,X,g=unpack(sol.x[:n0]); e=np.linalg.norm(proj(C,X)-uv,axis=1); w=[]; _,out=curves(sol.x,w)
print('cost',round(sol.cost,1),'marks median %.2f px, 90%% %.1f'%(np.median(e),np.percentile(e,90)),'nfev',sol.nfev,{a:round(float(b),4) for a,b in zip(gs,g)})
for c,k in enumerate(keys):
    m=np.flatnonzero(cam==c); M=Ro.from_rotvec(C[c,:3]).as_matrix(); f=M[2]
    print(f"  {k}: eye {C[c,3:6].round(2).tolist()} lens {np.exp(C[c,6])/np.hypot(*size[k])*43.267:.1f} fx {f[0]:.3f} fz {f[2]:.3f} pp {(C[c,7:9]*100).round().tolist()} med {np.median(e[m]):.1f} worst",', '.join(f"{names[ia[i]]} {e[i]:.0f}" for i in m[np.argsort(-e[m])][:3]),'| curves',' '.join(f'{a}{"S" if s>0 else "P"} {v:.1f}' for a,kk,s,v in w if kk==k[-3:]))
for nm,P in out.items():
    print(nm); print('   '+'  '.join('%.1f: %.3f %.3f'%(z,np.interp(z,P[:,2],P[:,0]),np.interp(z,P[:,2],P[:,1])) for z in np.arange(np.ceil(P[0,2]*2)/2,P[-1,2]+.01,.5)))
cams={}
for c,k in enumerate(keys):
    M=Ro.from_rotvec(C[c,:3]).as_matrix(); w_,h_=size[k]
    cams[k]={'R':np.stack([B@M[0],-(B@M[1]),-(B@M[2])]).round(7).tolist(),'eye':(B@C[c,3:6]).round(4).tolist(),'f':round(float(np.exp(C[c,6])/w_),5),'c':[round(.5+C[c,7]*100/w_,5),round(h_/w_/2+C[c,8]*100/w_,5)],'size':[w_,h_]}
json.dump({'cams':cams,'points':{n:X[i].round(4).tolist() for n,i in ix.items()}},open('ba.json','w'))
json.dump({k:v.round(4).tolist() for k,v in out.items()},open('lines.json','w'))
