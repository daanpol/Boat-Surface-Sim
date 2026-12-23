"""Curves on the hull from traced polylines in several calibrated photos (plain numpy and scipy).
curve(name, obs, ...) fits x(z), y(z) as stiff cubic B-splines so that the projected curve passes the snapped edge points."""
import json, glob, os
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter1d
from scipy.optimize import least_squares
from scipy.interpolate import BSpline
WT='C:/Claude Scratch/BoatSim/wt/boat-warpath/tools/blender/fleet/warpath/'
CAM=json.load(open(WT+'cameras.json'))
PH={os.path.basename(f)[:-4]:f for f in glob.glob('C:/ChatGPT/Boat Sim/References/KEEL35/warpath/*/*.jpg')}
_im={}
def image(k):
    if k not in _im: _im[k]=np.asarray(Image.open(PH[k]).convert('RGB')).astype(np.float32)
    return _im[k]
def project(k,P):
    """hull-local (n,3) to pixels"""
    c=CAM[k]; P=np.asarray(P,float); B=np.stack([P[:,0],-P[:,2],P[:,1]],1)
    q=(B-np.array(c['eye']))@np.array(c['R']).T
    return (np.stack([-q[:,0]/q[:,2],q[:,1]/q[:,2]],1)*c['f']+c['c'])*c['size'][0]
def eye(k): e=CAM[k]['eye']; return np.array([e[0],e[2],-e[1]])
def ray(k,uv):
    c=CAM[k]; y=(np.asarray(uv,float)/c['size'][0]-c['c'])/c['f']
    d=np.stack([y[:,0],-y[:,1],-np.ones(len(y))],1)@np.array(c['R'])
    d=np.stack([d[:,0],d[:,2],-d[:,1]],1); return d/np.linalg.norm(d,axis=1,keepdims=True)
def on_plane(k,uv,axis,value):
    e,d=eye(k),ray(k,uv); return e+d*((value-e[axis])/d[:,axis])[:,None]
def densify(p,step):
    p=np.asarray(p,float); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
    t=np.linspace(0,s[-1],max(2,int(s[-1]/step)+1)); return np.stack([np.interp(t,s,p[:,i]) for i in (0,1)],1)
def smooth_poly(p,step):
    """dense smooth curve through marks (Catmull-Rom like, by cubic interpolation over arc length)"""
    from scipy.interpolate import PchipInterpolator
    p=np.asarray(p,float); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
    if len(p)<3: return densify(p,step)
    t=np.linspace(0,s[-1],max(2,int(s[-1]/step)+1)); return PchipInterpolator(s,p,axis=0)(t)
def snap(k,p,reach=4,step=5,chan=(.3,.59,.11),sign=0):
    """move points along their normal to the strongest edge. sign +1: brighter on the left of the walk."""
    q=smooth_poly(p,step)
    if reach<=0: return q
    t=np.gradient(q,axis=0); t/=np.linalg.norm(t,axis=1,keepdims=True); n=np.stack([t[:,1],-t[:,0]],1)   # left of the walk on screen (y down)
    a=np.arange(-reach-1.5,reach+1.6,.25)
    xy=q[:,None]+n[:,None]*a[None,:,None]
    im=image(k)@np.array(chan,np.float32)
    v=map_coordinates(im,[xy[...,1]-.5,xy[...,0]-.5],order=1,mode='nearest')
    g=gaussian_filter1d(np.gradient(gaussian_filter1d(v,1.6,axis=1),axis=1),6/step*1.2,axis=0)
    g=np.abs(g) if sign==0 else g*sign
    inside=(np.abs(a)<=reach); g=np.where(inside,g,-1e9)
    # smooth path by dynamic programming
    m,na=g.shape; cost=-g/np.maximum(np.abs(np.where(inside,g,0)).max(),1e-6); D=cost[0].copy(); back=np.zeros((m,na),int)
    pen=.02*np.subtract.outer(np.arange(na),np.arange(na))**2
    for i in range(1,m):
        T=D[:,None]+pen; back[i]=T.argmin(0); D=T.min(0)+cost[i]
    j=np.zeros(m,int); j[-1]=D.argmin()
    for i in range(m-1,0,-1): j[i-1]=back[i,j[i]]
    return q+n*a[j][:,None]
def basis(a,b,n):
    k=np.r_[[a]*3,np.linspace(a,b,n-2),[b]*3]; return lambda c: BSpline(k,c,3,extrapolate=True)
def curve(name,obs,z0,z1,n=9,stiff=1e-3,stiffx=.05,centre=False,start=None,soft=2.,log=True,fixed=()):
    """obs: list of (photo, side +1/-1, points px (m,2)). fixed: [(z,x,y,weight)] known points."""
    f=basis(z0,z1,n); zs=np.linspace(z0,z1,240)
    zc=np.linspace(z0,z1,n)
    if start is None: start=lambda z:(np.full(len(z),1.),np.full(len(z),.6))
    x0,y0=start(zc); c0=np.r_[x0,y0] if not centre else np.asarray(y0,float)
    def pts(c):
        y=f(c[-n:])(zs); x=np.zeros(len(zs)) if centre else f(c[:n])(zs); return np.stack([x,y,zs],1)
    W=[2048/CAM[k]['size'][0] for k,_,_ in obs]
    def res(c):
        P=pts(c); r=[]
        for (k,s,q),w in zip(obs,W):
            uv=project(k,P*[s,1,1]); a,ab=uv[:-1],np.diff(uv,axis=0)
            d=q[:,None]-a[None]; t=np.clip((d*ab).sum(-1)/np.maximum((ab*ab).sum(-1),1e-9),0,1)
            e=d-ab*t[...,None]; i=(e**2).sum(-1).argmin(1); j=np.arange(len(q)); nrm=np.stack([-ab[i,1],ab[i,0]],1); nrm/=np.maximum(np.linalg.norm(nrm,axis=1,keepdims=True),1e-9)
            v=(e[j,i]*nrm).sum(1); endpt=((i==0)&(t[j,i]==0))|((i==len(ab)-1)&(t[j,i]==1))
            r.append(np.where(endpt,0,v)*w/np.sqrt(len(q))*3)
        cc=c.reshape(-1,n); r.append((np.diff(cc,3,axis=1)*np.array(([[stiffx]] if not centre else [])+[[stiff]])).ravel()*1e3)
        for z,x,y,wt in fixed:
            if not centre and x is not None: r.append(np.atleast_1d((f(c[:n])(z)-x)*wt*100))
            if y is not None: r.append(np.atleast_1d((f(c[-n:])(z)-y)*wt*100))
        return np.concatenate([np.atleast_1d(q) for q in r])
    s=least_squares(res,c0,loss='soft_l1',f_scale=soft)
    P=pts(s.x)
    if log:
        r=res(s.x); at=0; txt=[]
        for k,sd,q in obs:
            v=r[at:at+len(q)]*np.sqrt(len(q))/3; at+=len(q); txt.append(f"{k[-3:]}{'S' if sd>0 else 'P'} {np.sqrt((v**2).mean()):.1f}")
        print(name,'rms px:',', '.join(txt))
    return P
