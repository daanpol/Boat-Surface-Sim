from lines import *
from PIL import ImageFont
F=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',18)
def curv(P):
    s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; u=np.linspace(0,s[-1],500)
    Q=np.stack([np.interp(u,s,P[:,i]) for i in (0,1)],1)
    return Q,u
def comb():
    z=np.linspace(S.BOW+.004,S.RAIL_END,1500); zc=np.linspace(S.CHINE_START+.004,4.05,1500)
    zd=np.linspace(-4.05,3.45,1500); zs=np.linspace(-3.7,4.1,1500); zk=np.linspace(-4.38,4.05,1500)
    C={'rail, plan':(z,S.rail(z)[:,0],1),'rail, side':(z,S.rail(z)[:,1],1),'chine, plan':(zc,S.chine(zc)[:,0],1),'chine, side':(zc,S.chine(zc)[:,1],1),
       'deck centreline, side':(zd,S.deck(0*zd,zd),1),'deck at 0.6 m, side':(zd,S.deck(0*zd+.6,zd),1),'white line, side':(zs,S.stripes(zs)[:,0],1),'stem and keel, side':(zk,S.keel(zk),1),
       'topside t=.25, plan':(None,.25,0),'topside t=.5, plan':(None,.5,0),'topside t=.75, plan':(None,.75,0)}
    k=np.linspace(0,1,1500); r=S.rim(k); C['ledge and tail, plan']=(r[:,2],r[:,0],1)
    H=190; im=Image.new('RGB',(1900,H*len(C)),'white'); d=ImageDraw.Draw(im); sc=205
    for i,(n,(a,b,_)) in enumerate(C.items()):
        if a is None: P=S.side(b,np.linspace(.0005,1,1500)); a,b=P[:,2],P[:,0]
        P=np.stack([a,b],1); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]
        u=np.linspace(0,s[-1],700); X=np.interp(u,s,a); Y=np.interp(u,s,b); h=u[1]
        sm=lambda v:v
        dx,dy=np.gradient(X,h),np.gradient(Y,h); ddx,ddy=np.gradient(dx,h),np.gradient(dy,h)
        K=(dx*ddy-dy*ddx); K[:3]=K[3]; K[-3:]=K[-4]
        K=np.convolve(np.pad(K,6,'edge'),np.ones(13)/13,'valid')
        y0=i*H+H-30-0; mid=(Y.max()+Y.min())/2
        px=lambda x,y:(950+x*sc, i*H+H*.55-(y-mid)*min(sc,120/max(np.ptp(Y),.05)*1.) )
        g=min(45/np.percentile(np.abs(K),92),120)
        pts=[px(x,y) for x,y in zip(X,Y)]; nx,ny=-dy,dx
        tips=[(p[0]+K[j]*g*nx[j]*-1,p[1]+K[j]*g*ny[j]) for j,p in enumerate(pts)]
        for j in range(0,700,5): d.line([pts[j],tips[j]],fill=(60,140,230))
        d.line(tips,fill=(20,60,160),width=1); d.line(pts,fill=(200,30,20),width=2)
        dk=np.gradient(K); tol=.02*np.abs(K).max(); turns=0; last=0; ext=K[0]
        for v in K:       # count reversals larger than 4 % of the peak
            if last>=0 and v>ext: ext=v; last=1 if last==0 else last
            elif last<=0 and v<ext: ext=v; last=-1 if last==0 else last
            if last==1 and ext-v>2*tol: turns+=1; last=-1; ext=v
            elif last==-1 and v-ext>2*tol: turns+=1; last=1; ext=v
        signs=int((np.diff(np.sign(np.where(np.abs(K)<tol,0,K)[np.abs(K)>=tol]))!=0).sum())
        d.text((8,i*H+6),f'{n}: {turns} turning points of curvature, {signs} changes of sign, max {np.abs(K).max():.2f} 1/m',fill='black',font=F); print(n,turns,signs,round(np.abs(K).max(),2))
    im.save(OUT/'combs.png')
def contours():
    im=Image.new('RGB',(1900,1500),'white'); d=ImageDraw.Draw(im); sc=205
    ox,oy=950,360
    # side view: buttock-like lines of equal half breadth and waterlines in plan
    z=np.linspace(-4.38,4.3,900)
    for k in range(-4,33):       # waterlines every 5 cm
        y=k*.05
        x=np.full(len(z),np.nan)
        c=S.chine(np.maximum(z,S.CHINE_START)); kk=S.keel(z)
        up=(y>=np.where(z>S.CHINE_START,c[:,1],kk))&(y<=np.minimum(S.seam(np.minimum(z,4.3)),9))
        x[up]=S.side_x(np.full(up.sum(),y),z[up])
        ss=np.linspace(0,1,80); Z,Q=np.meshgrid(z[z>S.CHINE_START],ss); B_=S.bottom_at(Q,Z)[...,1]
        lo=(z>S.CHINE_START)&(y<c[:,1])&(y>kk)
        for i in np.flatnonzero(lo):
            b=S.bottom_at(ss,np.full(80,z[i])); x[i]=np.interp(y,b[:,1],b[:,0])
        x[z>S.transom(np.nan_to_num(x),y)]=np.nan
        p=[(ox+a*sc,oy-b*sc) for a,b in zip(z,x)]
        for i in range(len(p)-1):
            if np.isfinite(x[i]+x[i+1]) and abs(x[i]-x[i+1])<.08: d.line([p[i],p[i+1]],fill=(20,60,160) if k%4 else (200,30,20),width=1)
    d.text((8,8),'waterlines every 5 cm (red every 20 cm), plan, bow left',fill='black',font=F)
    # deck contours
    oy2=760; zz=np.linspace(-4.3,4.35,700); xs=np.linspace(0,1.31,260); Z,X=np.meshgrid(zz,xs); Y=S.deck(X,Z); C=S._corner(zz)[:,0]; Y=np.where(X<C[None],Y,np.nan)
    lev=np.floor(Y/.01)
    e=(np.diff(lev,axis=0)[:,:-1]!=0)|(np.diff(lev,axis=1)[:-1]!=0); ok=np.isfinite(Y[:-1,:-1]+Y[1:,1:])
    for i,j in zip(*np.nonzero(e&ok)):
        red=int(lev[i,j])%5==0
        d.point((ox+zz[j]*sc,oy2-xs[i]*sc),fill=(200,30,20) if red else (20,60,160))
    d.text((8,oy2-300),'deck, height lines every 1 cm',fill='black',font=F)
    # sections every 0.4 m
    oy3=1440; s2=420
    for i,q in enumerate(np.arange(-4.2,4.05,.3)):
        a=S.side_at(np.linspace(0,1,60),q); ok=S._ends(np.linspace(0,1,60))[0]<=q; a=a[ok]
        b=S.bottom_at(np.linspace(0,1,40),q) if q>S.CHINE_START else np.zeros((0,3)); sh=S.shell(np.linspace(0,3,120),q); a=a[a[:,1]<=S.seam(q)+1e-6]
        sgn=-1 if q<-.3 else 1; x0=950+sgn*20
        for part,cl in ((b,(60,140,230)),(a,(200,30,20)),(sh,(120,40,160))):
            if len(part)>1: d.line([(x0+sgn*p[0]*s2,oy3-p[1]*s2*.0-p[1]*s2) for p in part],fill=cl,width=1)
    d.text((8,oy3-640),'frames every 30 cm: forward left, aft right',fill='black',font=F)
    im.save(OUT/'contours.png')
if __name__=='__main__': comb(); contours()
