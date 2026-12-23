import sys,types,importlib.util,numpy as np
R='C:/Claude Scratch/BoatSim/wt/boat-unlimited/tools/blender/'
s=importlib.util.spec_from_file_location('kf.fair',R+'lib/kf/fair.py'); fair=importlib.util.module_from_spec(s); k=types.ModuleType('kf'); sys.modules['kf.fair']=fair; s.loader.exec_module(fair); k.fair=fair; sys.modules['kf']=k
sys.path.insert(0,R+'fleet/unlimited')
import shape as S
from meas import *
def hit(key,uv,side=1,lo=3,hi=250):
    """(u,z) of a photo point on the hood."""
    e,d=ray(key,uv); e=e*[side,1,1]; d=d*[side,1,1]
    dist=np.linalg.norm(e-np.array([0,.9,-1.9])); t=np.linspace(max(dist-2,.3),dist+2,4000); Q=e+d*t[:,None]
    z=np.clip(Q[:,2],S.NOSE+1e-6,S.POD_END); tz=S._t(z); w=S._half(tz); m=S._wide(tz); up=S._crown(tz)-m
    f=np.where(Q[:,1]>m,(Q[:,0]/w)**2+((Q[:,1]-m)/up)**2-1,np.abs(Q[:,0])/w-1); f[(Q[:,2]<S.NOSE)|(Q[:,2]>0)]=1
    i=np.flatnonzero((f[:-1]>0)&(f[1:]<=0))
    if not len(i): return None
    q=Q[i[0]]; zz=q[2]; tz=S._t(zz); a=np.arctan2(q[0]/S._half(tz),(q[1]-S._wide(tz))/(S._crown(tz)-S._wide(tz)))
    return np.array([a/(np.pi/2),zz]),q
if __name__=='__main__':
    for z in (-3.0,-2.8,-2.4,-2.0,-1.5,-1.1): print(z,S.hood(np.array([0,.25,.5,.75,1,1.5,2]),z).round(3)[:,:2].tolist())
    def show(t,key,c,L,side): 
        print(t); 
        for uv in L:
            h=hit(key,c(*uv),side); print('  ',uv,None if h is None else (h[0].round(3).tolist(),h[1].round(3).tolist()))
    k3='urg25-338'
    show('338 side window black outer (P)',k3,l38,((985,768),(1200,778),(1400,790),(1600,805),(1690,820),(1715,850),(1710,960),(1690,995),(1600,1003),(1300,1010),(1080,1012),(1030,1000),(1000,960),(980,850)),-1)
    show('338 side pane bolts',k3,l38,((992,787),(1063,787),(1135,790),(1205,797),(1276,801),(1345,806),(1412,810),(1480,814),(1543,820),(1607,825),(1672,836),(1690,870),(1688,924),(1672,972),(1630,977),(1565,978),(1498,981),(1432,983),(1365,986),(1298,987),(1230,986),(1163,988),(1091,991),(1018,985)),-1)
    show('338 windshield (P)',k3,l38,((730,752),(840,752),(862,775),(885,860),(900,960),(890,1000),(330,1003),(250,962)),-1)
    show('338 windshield bolts',k3,l38,((725,765),(795,770),(845,790),(860,842),(873,900),(877,967),(820,996),(752,995),(692,995),(623,997),(550,997),(478,998),(405,1000),(328,992)),-1)
    show('338 black band',k3,l38,((105,1033),(300,1020),(600,1020),(900,1022),(1300,1020),(1690,1003),(672,752),(850,755),(980,768),(1650,810),(1700,830)),-1)
    show('338 lid seam',k3,l38,((820,683),(950,693),(1100,697),(1400,712),(1600,725),(1700,724),(1755,705),(1775,680)),-1)
    show('338 name Jamie base, end',k3,l38,((1068,755),(1305,757),(1595,792),(1080,722)),-1)
    show('274 S window',"urg25-274",r74,((590,490),(700,478),(880,470),(885,555),(610,553)),1)
    show('130 windshield edge P',"urg25-130",n130,((1040,296),(1075,300),(1110,330),(1125,370),(1130,400),(1060,420),(990,424)),-1)
    show('130 stripe lid',"urg25-130",n130,((1040,280),(1035,294)),-1)
    show('106 none',"urg25-226",l26,((1640,120),(1690,180),(1730,300),(1700,340),(1600,352),(1400,340),(1280,320),(1230,280),(1050,330)),-1)
