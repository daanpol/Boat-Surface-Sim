from rigid import *
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
t,P,d=load('race-wheel',.65);fs=30;r=d['ref'];g=parts(P)
def move(names):
    D=np.array([P[k]-P[k][r] for k in names]);n=np.isfinite(D[:,:,0]).sum(0);m=np.nanmedian(D,0);m[n<3]=np.nan;return m
h=move(g['hand']);c=move(g['column']);y=h[:,1]-c[:,1]
wheel=y/205*180/np.pi            # ellipse of the rim: half height 220 px, hand 21 deg below the hub
np.savez('race-wheel-pose.npz',t=t,wheel=wheel)
print('seconds measured',np.isfinite(wheel).sum()/fs);
ok=np.flatnonzero(np.isfinite(wheel));runs=np.split(ok,np.flatnonzero(np.diff(ok)>3)+1)
for q in runs:
    if len(q)>40:
        w=fill(wheel[q[0]:q[-1]+1]);print('run %.1f-%.1f s'%(t[q[0]],t[q[-1]]));rows(' wheel angle',w,fs,'deg');v=np.gradient(band(w,fs,None,6),1/fs);print('   speed rms %.0f max %.0f deg/s, turns of direction per s %.1f'%(rms(v),abs(v).max(),(np.diff(np.sign(v))!=0).sum()/(len(w)/fs)))
fig,a=plt.subplots(figsize=(14,3.5));a.plot(t,wheel,'.-',ms=3,lw=.8);a.grid(alpha=.3);a.set_ylabel('wheel angle [deg]');plt.tight_layout();plt.savefig('../race-wheel.png',dpi=70)
