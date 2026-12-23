"""Trace flat artwork to smooth vector outlines (marching squares, corner-preserving smoothing)."""
import numpy as np
from PIL import Image
def contours(a, level):
    """Closed loops of a == level on a scalar field, bilinear edges. Loops keep the high side on the left."""
    h,w=a.shape; b=a>level; seg={}
    def pt(i,j,horizontal):   # crossing on the edge from (j,i) to right / down
        if horizontal: t=(level-a[j,i])/(a[j,i+1]-a[j,i]); return (i+t,j)
        t=(level-a[j,i])/(a[j+1,i]-a[j,i]); return (i,j+t)
    code=b[:-1,:-1]*1+b[:-1,1:]*2+b[1:,1:]*4+b[1:,:-1]*8
    T={1:[(3,0)],2:[(0,1)],3:[(3,1)],4:[(1,2)],5:[(3,2),(1,0)],6:[(0,2)],7:[(3,2)],8:[(2,3)],9:[(2,0)],10:[(0,3),(2,1)],11:[(2,1)],12:[(1,3)],13:[(1,0)],14:[(0,3)]}
    key=lambda i,j,e:{0:(i,j,1),2:(i,j+1,1),3:(i,j,0),1:(i+1,j,0)}[e]
    for j,i in zip(*np.nonzero((code>0)&(code<15))):
        for p,q in T[int(code[j,i])]: seg.setdefault(key(i,j,p),[]).append(key(i,j,q))
    loops=[]
    while seg:
        s=next(iter(seg)); L=[s]; c=s
        while True:
            n=seg[c].pop()
            if not seg[c]: del seg[c]
            if n==s or n not in seg:
                if n!=s: L.append(n)
                break
            L.append(n); c=n
        loops.append(np.array([pt(i,j,bool(f)) for i,j,f in L]))
    return loops
def area(p): q=np.roll(p,-1,0); return (p[:,0]*q[:,1]-q[:,0]*p[:,1]).sum()/2
def resample(p,step):
    q=np.vstack([p,p[:1]]); s=np.r_[0,np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; n=max(8,int(s[-1]/step)); t=np.linspace(0,s[-1],n+1)[:-1]
    return np.stack([np.interp(t,s,q[:,k]) for k in (0,1)],1)
def smooth(p,sigma=1.6,step=.5,reach=3.,angle=38):
    p=resample(p,step); n=len(p); r=int(reach/step)
    if n<6*r: return p
    # presmooth lightly before looking for corners
    def blur(q,s,closed=True):
        k=int(4*s)+1; g=np.exp(-.5*(np.arange(-k,k+1)/s)**2); g/=g.sum()
        e=np.vstack([q[-k:],q,q[:k]]) if closed else np.vstack([2*q[0]-q[k:0:-1],q,2*q[-1]-q[-2:-k-2:-1]])
        return np.stack([np.convolve(e[:,c],g,'valid') for c in (0,1)],1)
    q=blur(p,1.2)
    a=q-np.roll(q,r,0); b=np.roll(q,-r,0)-q
    turn=np.abs(np.degrees(np.arctan2(a[:,0]*b[:,1]-a[:,1]*b[:,0],(a*b).sum(1))))
    top=np.array([turn[(i+np.arange(-r,r+1))%n].max() for i in range(n)])
    corners=[i for i in range(n) if turn[i]==top[i] and turn[i]>angle]
    c=[]
    for i in corners:
        if not c or i-c[-1]>r: c.append(i)
    s=sigma/step
    if not c: return blur(p,s)
    # corner point: meet of the lines fitted on both sides
    P=p.copy()
    def fit(idx):
        m=p[idx%n]; o=m.mean(0); return o,np.linalg.svd(m-o)[2][0]
    for i in c:
        o1,d1=fit(np.arange(i-int(3.2*r/2),i-r//2)); o2,d2=fit(np.arange(i+r//2+1,i+int(3.2*r/2)+1))
        M=np.stack([d1,-d2],1)
        if abs(np.linalg.det(M))>.35:
            t=np.linalg.solve(M,o2-o1); x=o1+d1*t[0]
            if np.linalg.norm(x-p[i])<2.2: P[i]=x
    out=[]
    for i,j in zip(c,c[1:]+[c[0]+n]):
        run=P[np.arange(i,j+1)%n]
        k=int(4*s)+1
        if len(run)>2:
            # pull the points next to a corner on to the new corner
            m=min(r//2,(len(run)-1)//2)
            if m>0:
                f=np.linspace(0,1,m+1)[:,None]; run=run.copy(); run[:m+1]=run[0]*(1-f)+run[m]*f; run[-m-1:]=run[-m-1]*(1-f)+run[-1]*f
        if len(run)>2*k: run=blur(run,s,False)
        elif len(run)>8: run=blur(run,max(1.,len(run)/10),False) if len(run)>2*(int(4*max(1.,len(run)/10))+1) else run
        run[0],run[-1]=P[i],P[j%n]
        out.append(run[:-1])
    return np.vstack(out)
def simplify(p,tol):
    n=len(p); keep=np.zeros(n,bool); a=0; b=int(np.argmax(np.hypot(*(p-p[0]).T))); keep[[a,b]]=True; q=np.vstack([p,p[:1]]); st=[(a,b),(b,n)]
    while st:
        i,j=st.pop()
        if j-i<2: continue
        d=q[j]-q[i]; L=np.hypot(*d); v=q[i+1:j]-q[i]
        e=np.abs(d[0]*v[:,1]-d[1]*v[:,0])/L if L>1e-9 else np.hypot(*v.T)
        k=int(e.argmax())
        if e[k]>tol: m=i+1+k; keep[m]=True; st+=[(i,m),(m,j)]
    return p[keep]
def trace(field,level,small=12,tol=.1,**kw):
    out=[]
    for l in contours(field,level):
        if abs(area(l))<small: continue
        out.append(simplify(smooth(l,**kw),tol))
    return out
def up(img,k):   # smooth enlargement of a small source
    return img.resize((img.width*k,img.height*k),Image.BICUBIC)
