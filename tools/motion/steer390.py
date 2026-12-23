# Steering of the port 500R from depth: side lettering against front edge of the same cowl.
from rigid import *
import matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
t,P,d=load('mti390x-500r-stern',.8);fs=30;r=d['ref'];z=np.load('mti390x-500r-stern-pose.npz');B=z['B'];DK=z['DK']
side=[k for k in P if k.startswith('cowlB') and P[k][r][0]<1110 and 200<P[k][r][1]<310]
front=[k for k in P if k.startswith('cowlB') and P[k][r][0]>1120]+[k for k in P if k.startswith('lowB') and P[k][r][0]>1090 and P[k][r][1]<400]
print('side',[tuple(P[k][r].round()) for k in side],'\nfront',[tuple(P[k][r].round()) for k in front])
def group(names):
    D=[]
    for k in names:
        c=P[k]-P[k][r];D.append(c)
    return np.nanmedian(np.array(D),0)
# the turn and size of the picture are taken out with the pose of the lower part, which has the same steering
A=B[:,3]*np.exp(1j*np.radians(B[:,2]));at=1110+340j
def inframe(k):q=P[k][:,0]+1j*P[k][:,1];return (q-(B[:,0]+1j*B[:,1]))/A+at-(P[k][r][0]+1j*P[k][r][1])
s=np.nanmedian(np.array([inframe(k).real for k in side]),0);f=np.nanmedian(np.array([inframe(k).real for k in front]),0)
depth=.27 # m between the lettering (middle of the side) and the front edge, from the drawing of the cowl
yaw=np.degrees((s-f)/354/depth);w=(t>5.6)&(t<16.2)
rows('port steer from depth',yaw[w],fs,'deg')
y=band(yaw[w],fs,None,5);v=np.gradient(y,1/fs);print('speed rms %.1f max %.1f deg/s; reversals per s %.1f'%(rms(v),abs(v).max(),(np.diff(np.sign(band(yaw[w],fs,None,3)-0))!=0).sum()/10.6))
np.savez('mti390x-steer-pose.npz',t=t[w],yaw=yaw[w]-np.nanmedian(yaw[w]),smooth=y-np.median(y))
fig,a=plt.subplots(figsize=(14,3.5));a.plot(t[w],yaw[w]-np.nanmedian(yaw[w]),'.',ms=3);a.plot(t[w],y-np.median(y));a.set_ylim(-3,3);a.grid(alpha=.3);plt.tight_layout();plt.savefig('../mti390x-steer.png',dpi=70)
