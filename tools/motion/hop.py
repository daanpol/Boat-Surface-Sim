# python hop.py <track> <px per m> <cowl foot x> <y> [least correlation] [bow: 1 right, -1 left]
# Engine against hull in a side view. The hull motion is removed from every point of the
# engine first, then a rigid turn and shift (no size change) is fitted, close to the last picture.
from rigid import *
import sys,matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
def engine(P,names,H,r,at,S,tol=1.3,jump=2.5):
    R=np.array([P[k][r] for k in names]);R=R[:,0]+1j*R[:,1];c=complex(*at);n=len(H);out=np.full((n,5),np.nan);hc=c
    def run(order):
        last=(0,0j)
        for i in order:
            if not np.isfinite(H[i,0]):continue
            A=H[i,3]*np.exp(1j*np.radians(H[i,2]));Q=np.array([P[k][i] for k in names]);q=(Q[:,0]+1j*Q[:,1]-complex(H[i,0],H[i,1]))/A+c # back into the hull of picture r
            ok=np.isfinite(q);best=None;ix=np.flatnonzero(ok)
            for a in ix:
                for b in ix:
                    if b<=a or abs(R[a]-R[b])<25:continue
                    th=np.angle((q[b]-q[a])/(R[b]-R[a]))
                    if abs(np.degrees(th)-last[0])>jump:continue
                    s=(q[a]+q[b])/2-c-np.exp(1j*th)*((R[a]+R[b])/2-c)
                    if abs(s-last[1])>jump*2.2:continue
                    e=abs(np.exp(1j*th)*(R-c)+c+s-q);m=ok&(e<tol)
                    v=m.sum()-e[m].mean()-.25*abs(np.degrees(th)-last[0])
                    if best is None or v>best[0]:best=(v,m)
            if best is None or best[1].sum()<4:continue
            w=best[1].astype(float)
            for _ in range(4):
                W=w/w.sum();mr=(W*R).sum();mq=(W*np.where(ok,q,0)).sum();th=np.angle((W*np.conj(R-mr)*np.where(ok,q-mq,0)).sum());s=mq-c-np.exp(1j*th)*(mr-c)
                e=abs(np.exp(1j*th)*(R-c)+c+s-q);w=np.where(ok&(e<2*tol),1/(1+(e/.35)**2),0.)
            last=(np.degrees(th),s);out[i]=[s.real,s.imag,last[0],best[1].sum(),np.sqrt((w*np.where(ok,e,0)**2).sum()/w.sum())]
    run(range(r,n));run(range(r,-1,-1));return out
if __name__=='__main__':
    name=sys.argv[1];S=float(sys.argv[2]);at=(float(sys.argv[3]),float(sys.argv[4]));least=float(sys.argv[5]) if len(sys.argv)>5 else .7;bow=int(sys.argv[6]) if len(sys.argv)>6 else 1
    t,P,d=load(name,least);fs=d['fps']
    r=int(np.argmin([sum(abs(1-x[i][2]) if x[i] else 1 for x in d['p'].values()) for i in range(len(t))]))
    g=parts(P);H=pose(P,g['stern'],r,at,1.6);W=pose(P,g['stern']+g.get('fore',[]),r,at,4) if 'fore' in g else H
    E=engine(P,g['cowl'],H,r,at,S);mm=1000/S
    R={'hull pitch, bow up [deg]':-W[:,2]*bow,'engine - hull pitch, trim out + [deg]':E[:,2]*bow,'engine foot aft [mm]':-E[:,0]*mm*bow,'engine foot up [mm]':-E[:,1]*mm,'stern up in picture [m]':-(H[:,1]-np.nanmedian(H[:,1]))/S}
    np.savez(name+'-pose.npz',t=t,S=S,**{k:v for k,v in zip(('pitch','trim','aft','up','heave'),R.values())})
    print('reference picture',r,t[r],'engine missing',int(np.isnan(E[:,0]).sum()),'points used %.0f fit %.2f px, hull %.2f px'%(np.nanmedian(E[:,3]),np.nanmedian(E[:,4]),np.nanmedian(H[:,4])))
    for k,x in R.items():rows(k,x,fs,'')
    fig,ax=plt.subplots(len(R),1,figsize=(14,11),sharex=True)
    for a,(k,x) in zip(ax,R.items()):a.plot(t,x-np.nanmedian(x),'.-',lw=.8,ms=3);a.set_ylabel(k,fontsize=7);a.grid(alpha=.3)
    plt.tight_layout();plt.savefig('../'+name+'.png',dpi=70)
