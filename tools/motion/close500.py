from rigid import *
from hop import engine
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
name='mti440x-500r-close';t,P,d=load(name,.6);fs=30;S=650.;r=d['ref'];g=parts(P);mm=1000/S
power=g['power']+g['powerB']+g['powerC'];mid=g['mid']+g['clamp'];mount=g['mount']+g['hull']
at=(620,262)
MT=pose(P,mount,r,at,2.0);MT[abs(MT[:,2])>25]=np.nan
MD=engine(P,mid,MT,r,at,S,2.0,2.5);PW=engine(P,power,MT,r,at,S,2.0,2.5)
C={'mid section nod on the bracket [deg]':MD[:,2],'cowl nod on the bracket [deg]':PW[:,2],'cowl - mid nod [deg]':PW[:,2]-MD[:,2],'cowl - mid fore-aft [mm]':(PW[:,0]-MD[:,0])*mm,'cowl - mid up [mm]':-(PW[:,1]-MD[:,1])*mm,'mid up on the bracket [mm]':-MD[:,1]*mm}
for k,x in C.items():
    ok=np.isfinite(x);print(k,'measured',ok.sum(),'of',len(x),end=' ');rows('',x,fs,'')
fig,ax=plt.subplots(len(C),1,figsize=(13,13),sharex=True)
for a,(k,x) in zip(ax,C.items()):a.plot(t,x-np.nanmedian(x),'.-',lw=.9,ms=4);a.set_ylabel(k,fontsize=7);a.grid(alpha=.3)
plt.tight_layout();plt.savefig('../'+name+'.png',dpi=65)
np.savez(name+'-pose.npz',t=t,**{'c%d'%i:x for i,x in enumerate(C.values())})
