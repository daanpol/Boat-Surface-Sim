"""load shape.py without Blender; draw overlays"""
import sys, types, importlib.util
from cams import *
LIB=Path('C:/Claude Scratch/BoatSim/wt/boat-aquarama/tools/blender')
kf=types.ModuleType('kf'); kf.__path__=[str(LIB/'lib/kf')]; sys.modules['kf']=kf
sp=importlib.util.spec_from_file_location('kf.fair',LIB/'lib/kf/fair.py'); fair=importlib.util.module_from_spec(sp); sys.modules['kf.fair']=fair; sp.loader.exec_module(fair); kf.fair=fair
sys.path.insert(0,str(LIB/'fleet/aquarama')); import shape as S
OUT=Path('C:/Claude Scratch/BoatSim/shots/boat-aquarama/lines'); OUT.mkdir(parents=True,exist_ok=True)
W=np.linspace(0,1,140)
def curves():
    """name -> list of (points, colour) starboard"""
    o=[]
    for t in np.linspace(0,1,9): o.append((S.side(t,W),(255,220,0) if t in(0,1) else (0,255,120)))
    for w in np.r_[0,np.linspace(.03,1,26)]: o.append((S.side(np.linspace(0,1,24),w),(0,255,120)))
    for q in (0,.33,.66): o.append((S.bottom(q,W),(80,180,255)))
    for v in np.linspace(.05,1,20): o.append((S.bottom(np.linspace(0,1,12),v),(80,180,255)))
    zz=np.linspace(S.BOW+.03,4.25,160)
    for u in (0,.5,1,1.5,2,3): o.append((S.shell(u,zz),(255,80,255)))
    for z in np.linspace(-4.2,4.2,43): o.append((S.shell(np.linspace(0,3,60),z),(255,80,255)))
    k=np.linspace(0,1,120); o.append((S.rim(k),(255,60,60)))
    st=S.stripes(np.linspace(-3.7,4.1,60)); zz=np.linspace(-3.7,4.1,60)
    for i in range(3):
        y=st[:,i]; c=S.chine(zz); 
        x=np.where(y>c[:,1],S.side_x(np.maximum(y,c[:,1]),zz),0)
        b=y<c[:,1]
        kk=S.keel(zz); x=np.where(b,c[:,0]*(y-kk)/(c[:,1]-kk),x)
        o.append((np.stack([x,y,zz],1),(255,255,255)))
    return o
def overlay(key,sides=(1,-1),scale=1.,name=None,crop=None,which=None,alpha=1):
    im=Image.open(photo(key)).convert('RGB'); s=scale; im=im.resize((round(im.width*s),round(im.height*s)))
    lay=Image.new('RGBA',im.size,(0,0,0,0)); d=ImageDraw.Draw(lay)
    for P,c in curves():
        if which and not which(P,c): continue
        for sd in sides:
            q=project(key,P*[sd,1,1])*s
            d.line([tuple(p) for p in q],fill=c+(200,),width=1)
    im=Image.alpha_composite(im.convert('RGBA'),lay).convert('RGB')
    if crop: im=im.crop(tuple(round(v*s) for v in crop))
    f=OUT/f'{name or key}.png'; im.save(f); print(f,im.size)
