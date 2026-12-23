# Pose of rigid parts from many tracked points: robust similarity (shift, turn, size) per picture.
from lib import *
def parts(P):
    g={}
    for k in P:g.setdefault(k.rsplit('_',1)[0],[]).append(k)
    return g
def fit(R,Q,W):
    # Q = s*Rot*R + shift, weighted, complex numbers
    r=R[:,0]+1j*R[:,1];q=Q[:,0]+1j*Q[:,1];w=W/W.sum();mr=(w*r).sum();mq=(w*q).sum()
    a=(w*np.conj(r-mr)*(q-mq)).sum()/((w*abs(r-mr)**2).sum()+1e-9);return a,mq-a*mr
def pose(P,names,ref,at,tol=1.2):
    # at: point of the reference picture whose movement is reported
    R=np.array([P[k][ref] for k in names]);n=len(P[names[0]]);out=np.full((n,5),np.nan);c=at[0]+1j*at[1]
    for i in range(n):
        Q=np.array([P[k][i] for k in names]);W=np.isfinite(Q[:,0]).astype(float)
        if W.sum()<3:continue
        Q=np.where(np.isfinite(Q),Q,0);best=None
        idx=np.flatnonzero(W)
        for a in range(len(idx)):       # start from pairs, keep the largest agreeing set
            for b in range(a+1,len(idx)):
                w=np.zeros(len(W));w[[idx[a],idx[b]]]=1
                if np.hypot(*(R[idx[a]]-R[idx[b]]))<30:continue
                A,B=fit(R,Q,w);e=abs(A*(R[:,0]+1j*R[:,1])+B-(Q[:,0]+1j*Q[:,1]));s=((e<tol)&(W>0)).sum()-e[(e<tol)&(W>0)].mean()
                if best is None or s>best[0]:best=(s,(e<tol)&(W>0))
        if best is None or best[1].sum()<3:continue
        w=best[1].astype(float)
        for _ in range(3):
            A,B=fit(R,Q,w);e=abs(A*(R[:,0]+1j*R[:,1])+B-(Q[:,0]+1j*Q[:,1]));w=W/(1+(e/.35)**2)*(e<2.5*tol)
            if (w>0).sum()<3:break
        m=A*c+B;out[i]=[m.real,m.imag,np.degrees(np.angle(A)),abs(A),np.sqrt((w*e*e).sum()/w.sum())]
    return out
