import json,numpy as np
from PIL import Image,ImageDraw
from trace import *
REF='C:/Claude Scratch/BoatSim/refs/unlimited/'; K35='C:/ChatGPT/Boat Sim/References/KEEL35/unlimited/'
im=Image.open(REF+'u11_gal_96.jpg').convert('RGB'); a=np.asarray(im.crop((225,35,1210,440)),float); R,G,B=a[...,0],a[...,1],a[...,2]
art={}
L=trace(R,140,small=20); big=lambda l:np.ptp(l[:,0])
inbox=lambda l,x0,y0,x1,y1: l[:,0].min()>=x0 and l[:,0].max()<=x1 and l[:,1].min()>=y0 and l[:,1].max()<=y1
letters=[l for l in L if inbox(l,170,80,820,230)]
navy=[l for l in trace(R,95,small=5e4,sigma=2.5) if big(l)>900][0]
key=[l for l in trace(R,95,small=5e4,sigma=2.5) if 800<big(l)<900]
white=[l for l in trace(np.minimum(B,255),175,small=5e4,sigma=2.5) if 900<big(l)<960]
print('navy',navy.min(0),navy.max(0),'key',[(k.min(0),k.max(0)) for k in key],'gold',[(k.min(0),k.max(0)) for k in white])
gold=white[0]
cx=(gold[:,0].min()+gold[:,0].max())/2; W=np.ptp(gold[:,0]); y0=None
def norm(l): return np.stack([(l[:,0]-cx)/W,-(l[:,1])/W],1)
off=-(gold[:,1].min()+gold[:,1].max())/2/W
def put(ls): return [(norm(l)-[0,off]).round(5).tolist() for l in ls]
art['letters']=put(letters); art['navy']=put([navy]); art['key']=put(key); art['gold']=put([gold])
# tagline from the dark sky of urg25-226
im=Image.open(K35+'01-Bow/urg25-226.jpg').convert('RGB'); c=im.crop((1160,322,1750,374)); up_=up(c,2); a=np.asarray(up_,float)
T=trace(a[...,0],150,small=30,sigma=2.0,step=1.,reach=6,tol=.2); lo=np.min([l.min(0) for l in T],0);hi=np.max([l.max(0) for l in T],0); w=hi[0]-lo[0]
capF=[l for l in T if l[:,0].min()<lo[0]+3][0]; base=capF[:,1].max(); cap=np.ptp(capF[:,1])
art['tagline']=[np.stack([(l[:,0]-lo[0])/cap,(base-l[:,1])/cap],1).round(4).tolist() for l in T]
print('tagline width in cap heights',w/cap,len(T))
# 11 of the team logo
c=im.crop((1500,1155,1775,1350)); a=np.asarray(up(c,2),float)
E=trace(a.min(-1),170,small=300,sigma=2.0,step=1.,reach=6,tol=.2)
for l in E: print('11?',l.min(0),l.max(0),area(l))
json.dump(art,open('art1.json','w'))
def show(ls,size,sc,o,name,evenodd=True,bg=(20,60,120)):
    S=4; I=Image.new('L',(size[0]*S,size[1]*S),0); acc=np.zeros((size[1]*S,size[0]*S),bool)
    for l in ls:
        J=Image.new('L',I.size,0); ImageDraw.Draw(J).polygon([((x*sc+o[0])*S,(o[1]-y*sc)*S) for x,y in l],fill=1); acc^=np.asarray(J,bool)
    Image.fromarray((acc*255).astype(np.uint8)).resize(size,Image.LANCZOS).save(name)
show(art['letters'],(1900,640),1900,(950,320),'v_letters.png'); show(art['gold']+art['navy']+art['key'],(1900,640),1900,(950,320),'v_badge.png')
show(art['tagline'],(1900,200),1800/(w/cap),(40,130),'v_tag.png')
