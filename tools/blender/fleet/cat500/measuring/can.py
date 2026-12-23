from curves import *
from kf import photos
from low import chine,strake,keel
B='cat500'
print('chine/strake with guided x')
gx=lambda z:np.interp(z,[-5.71,-5.5,-5.2,-5,-4.5,-4,-3.5,-3,-2,-1,0,1.5,5.7],[.964,1.05,1.12,1.155,1.18,1.205,1.25,1.31,1.40,1.45,1.48,1.495,1.50])
gs=lambda z:np.interp(z,[-5.71,-5,-4.5,-4,-3.5,-3,-2,0,5.7],[.96,.995,1.06,1.13,1.18,1.21,1.25,1.29,1.30])
for z in np.r_[-5.5,-5.2,-5,-4.75,-4.5,-4,-3.5,-3,-2.5,-2,-1,0,.5,1.5,2.5,5.5]:
    a,_=solve(chine,z,(gx(z),.3),((gx(z),.01),None)); b,_=solve(strake,z,(gs(z),.2),((gs(z),.01),None)); print(f'{z:6.2f} chine {a[0]:.3f} {a[1]:.3f}  strake {b[0]:.3f} {b[1]:.3f}')
deckc=lambda z:np.interp(z,[-4.6,-3,-1,.5,2.5,4.7,5.7],[.98,1.18,1.30,1.325,1.23,.84,.66])
def pl(k,uv,ax,val): return photos.on_plane(B,k,uv,ax,val)
print('canopy foot from t1')
q=lambda pts,s,ox,oy:cr(pts,s,ox,oy)
for name,pts in (('port',[(265,550),(270,640),(300,760),(340,860),(400,970),(470,1080),(540,1190),(600,1275),(640,1315),(657,1325)]),('stbd',[(798,800),(790,900),(770,1010),(745,1120),(720,1220),(690,1295),(665,1325)])):
    for uv in q(pts,4.444,420,30):
        z=2.
        for _ in range(20):
            p=pl('c5-t1',uv,1,deckc(z)); z=p[2]
        print('  ',name,p.round(3))
print('roof silhouette on x=0')
for k,pts in (('c5-s1',cr([(1000,285),(1100,232),(1200,180),(1300,133),(1400,98),(1600,65),(1700,62),(1780,72),(1830,90),(1890,125)],3.333,10,490)),
              ('c5-b1',cr([(1060,290),(1000,245),(950,195),(900,150),(850,115),(790,95),(700,72),(600,62),(500,60),(420,70),(340,88),(260,112)],3.8,580,130)),
              ('c5-b4',[(490,161),(505,150),(518,142),(530,136),(545,132),(565,130.5),(590,131),(612,132.5),(635,138),(650,145),(668,153),(685,163),(700,176)])):
    print(k,' '.join('(%.2f,%.3f)'%(p[2],p[1]) for p in (pl(k,uv,0,0.) for uv in pts)))
print('tail ridge, transom centre',pl('c5-t1',(560,300),0,0.),pl('c5-t1',(582.3,399),0,0.))
im=None
from PIL import Image
im=np.asarray(Image.open(view.find_photo(B,'dwg-plan')).convert('RGB')).astype(int); org=(im[...,0]-im[...,2]>70)&(im[...,0]>110)
print('tunnel mouth edge plan')
for v in (90,95,100,110,130,157,190,210,220,225): 
    c=np.flatnonzero(org[v,:]); u=c[-1]+1; p=pl('dwg-plan',(u,v),1,.95); print('  v',v,p.round(3))
for u in (930,940,955,970,985,1000,1008):
    c=np.flatnonzero(org[:,u]); g=np.flatnonzero(np.diff(c)>20); 
    if len(g): a,b=c[g[0]]+1,c[g[0]+1]; print('  u',u,pl('dwg-plan',(u,a),1,.9).round(3),pl('dwg-plan',(u,b),1,.9).round(3))
