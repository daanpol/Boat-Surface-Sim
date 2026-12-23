import sys; sys.path.insert(0,__file__.rsplit('probes',1)[0])
from meter import *
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
np.set_printoptions(suppress=True,linewidth=200)
out={'351c':[(285,222),(180,262),(90,350),(30,470),(400,245),(520,320),(640,450),(750,620),(850,800),(930,980),(985,1250),(1005,1450)],
'343d':[(370,150),(270,185),(170,260),(110,370),(80,500),(480,170),(600,240),(700,350),(770,480),(805,600)],
'345a':[(960,355),(880,375),(800,440),(730,550),(1040,385),(1095,450)],
'147c':[(1655,1500),(1662,1400),(1690,1350)],'147d':[(1655,100),(1665,200),(1685,245)]}
inn={'351c':[(240,352),(330,385),(430,500),(530,650),(620,830),(690,1030),(750,1300)],'343d':[(365,218),(280,245),(200,330),(165,410),(450,232),(560,310),(660,430),(730,580)],'345a':[(975,400),(900,425),(830,490),(760,610)]}
t=np.linspace(0,2*np.pi,241)[:-1]; a=np.linspace(0,2*np.pi,49)[:-1]
def sil(key,c,tilt,yaw,R,r,which):
    # contour points of the torus: normal perpendicular to the view
    w=np.array([np.sin(yaw)*np.cos(tilt),np.sin(tilt),np.cos(yaw)*np.cos(tilt)]); u=np.cross((0,1,0),w);u/=np.linalg.norm(u); v=np.cross(w,u)
    e,_=np.array(ray((key,0,0))[0]),0
    ring=np.cos(t)[:,None]*u+np.sin(t)[:,None]*v; C=c+R*ring
    d=C-e; d/=np.linalg.norm(d,axis=1)[:,None]
    tang=-np.sin(t)[:,None]*u+np.cos(t)[:,None]*v
    n=np.cross(tang,d); n/=np.linalg.norm(n,axis=1)[:,None]
    s=np.sign((n*ring).sum(1))[:,None]
    P=C+(n*s if which=='o' else -n*s)*r
    return project(pixel((key,0,0))[0],P)
def res(p):
    c,tilt,yaw,R,r=p[:3],p[3],p[4],p[5],p[6]
    o=[]
    for S,k in ((out,'o'),(inn,'i')):
        for key,pts in S.items():
            q=np.array([pixel((key,*x))[1] for x in pts]); T=sil(key,c,tilt,yaw,R,r,k)
            A=T; B_=np.roll(T,-1,0); D=B_-A; L=(D*D).sum(1)
            s=np.clip(((q[:,None]-A)*D).sum(-1)/L,0,1); f=A+s[...,None]*D-q[:,None]
            o+=list(np.sqrt((f*f).sum(-1)).min(1))
    return np.array(o+[ (r-.017)/.002, yaw/.05])
best=None
for y0 in (1.4,1.5):
  for tl in (.2,.4):
    s=least_squares(res,[-.01,y0,2.2,tl,0,.16,.017],x_scale=[.01,.01,.01,.05,.05,.01,.001],loss='soft_l1',f_scale=2)
    if best is None or s.cost<best.cost:best=s
print(best.x.round(4),'tilt deg',np.degrees(best.x[3]).round(1),'yaw',np.degrees(best.x[4]).round(1),'err px',np.abs(best.fun[:-2]).mean().round(2),best.fun.round(1).max())
print('flange bolts',tri(('351c',1090,850),('343d',615,440)),'low bolt',meet(('351c',1285,1305),z=2.09))
print('column ring',tri(('351c',1000,1160),('343d',640,560)))
print('levers red: knob screw',tri(('351a',277,218),('343a',989,936),('345a',1097,157)),'low hole',tri(('351a',480,425),('343a',1093,1105)))
print('black: ',tri(('351a',1637,1118),('343b',1105,1268)),tri(('345a',470,488),('349a',1412,628),('347a',1323,728)))
print('black foot',tri(('351b',1010+0,1560),('343d',1225,625)))
print('rail inboard top corner', tri(('351b',1160,1160),('343b',1395,1165)), 'foot', PTS['gsAP'],PTS['gsFS'])
print('rail P', tri(('343a',425,535),('355a',20,565)), tri(('343a',745,525),('355a',225,562)))
print('rail S outer end', meet(('147b',180,1480),y=1.72), meet(('147b',180,715),y=1.75))
