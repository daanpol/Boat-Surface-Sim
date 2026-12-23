"""Curves of the hull from polylines in several calibrated photos: for every station z the point (x, y) that lies on all of them."""
import pk,numpy as np,json,sys
from kf import view
C=view.cameras('cat500')
def P(k,pts): return view.project(C[k],np.atleast_2d(pts))*C[k]['size'][0]
def sd(q,line):
    line=np.asarray(line,float); a,ab=line[:-1],np.diff(line,axis=0)
    t=((q-a)*ab).sum(1)/(ab*ab).sum(1)
    t2=t.copy(); lo=np.zeros(len(t)); hi=np.ones(len(t)); lo[0]=-.3; hi[-1]=1.3   # a little beyond the ends
    t2=np.clip(t,lo,hi); d=q-a-ab*t2[:,None]; i=(d*d).sum(1).argmin()
    n=np.array([-ab[i,1],ab[i,0]])/np.linalg.norm(ab[i]); out=(i==0 and t[i]<-.02) or (i==len(ab)-1 and t[i]>1.02)
    return d[i]@n, out
def solve(lines,z,x0,prior=(None,None),w=1.5):
    """lines: [(photo, side, polyline, weight)], prior (value, sigma) for x and y in metres"""
    x=np.array(x0,float)
    def r(v):
        R=[]
        for k,s,l,wt in lines:
            d,o=sd(P(k,[[s*v[0],v[1],z]])[0],l)
            R.append(0 if o else d*wt)
        for i,p in enumerate(prior):
            if p is not None: R.append((v[i]-p[0])/p[1]*w)
        return np.array(R)
    for _ in range(25):
        b=r(x); J=np.stack([(r(x+h)-b)/1e-3 for h in (np.array([1e-3,0]),np.array([0,1e-3]))],1)
        W=1/np.sqrt(1+(b/4)**2); A=(J*W[:,None]).T@J+np.eye(2)*1e-6; step=-np.linalg.solve(A,(J*W[:,None]).T@b); step=np.clip(step,-.2,.2); x=x+step
        if abs(step).max()<1e-5: break
    return x,r(x)[:len(lines)]
def cr(pts,s,ox,oy): return [(a/s+ox,b/s+oy) for a,b in pts]
