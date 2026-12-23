import json,numpy as np
F='C:/Claude Scratch/BoatSim/wt/boat-unlimited/tools/blender/fleet/unlimited/'
CAM=json.load(open(F+'cameras.json')); X={n:np.array(p) for n,p in CAM['points'].items()}
W=lambda k:CAM[k]['size'][0]
def crop(ox,oy,k): return lambda x,y:np.array([ox+x/k,oy+y/k])
b2h=lambda p:np.stack([p[...,0],p[...,2],-p[...,1]],-1); h2b=lambda p:np.stack([p[...,0],-p[...,2],p[...,1]],-1)
def ray(key,uv):
    c=CAM[key]; y=(np.asarray(uv,float)/W(key)-c['c'])/c['f']; d=np.array([y[0],-y[1],-1.])@np.array(c['R']); return b2h(np.array(c['eye'])),b2h(d/np.linalg.norm(d))
def proj(key,P):
    c=CAM[key]; q=(h2b(np.atleast_2d(np.asarray(P,float)))-c['eye'])@np.array(c['R']).T; return (np.stack([-q[:,0]/q[:,2],q[:,1]/q[:,2]],1)*c['f']+c['c'])*W(key)
def tri(s={},p={},show=''):
    A=np.zeros((3,3));b=np.zeros(3);L=[]
    for picks,sd in ((s,1),(p,-1)):
        for k,uv in picks.items():
            e,d=ray(k,uv); e=e*[sd,1,1]; d=d*[sd,1,1]; w=(CAM[k]['f']/np.linalg.norm(e))**2
            M=(np.eye(3)-np.outer(d,d))*w; A+=M;b+=M@e; L.append((k,uv,sd))
    x=np.linalg.solve(A,b); er={k[-3:]+('' if sd>0 else '-'):round(float(np.linalg.norm(proj(k,x*[sd,1,1])[0]-uv))*1920/W(k),1) for k,uv,sd in L}
    if show: print(f'{show:22}',x.round(3),er)
    return x
def on(key,uv,axis,val,side=1):
    e,d=ray(key,uv); q=e+d*(val-e[axis])/d[axis]; return q*[side,1,1]
f1=crop(330,490,4.75);f2=crop(700,490,4.634);l54=crop(100,880,2.375);r54=crop(800,880,2.2353);l46=crop(50,680,2.1111);r46=crop(900,680,2.1111)
l66=crop(170,680,2.2892);r66=crop(950,680,2.2353);l74=crop(100,580,2.1111);r74=crop(950,580,2.1111);dL=crop(60,480,2.0213);dR=crop(950,480,2.0213);n130=crop(130,200,1.8627)
b1=crop(220,280,2.5676);b2=crop(900,280,2.5635);b3=crop(620,880,2.4359);r10=crop(640,380,3.6538);l10=crop(180,400,3.6538);l78=crop(0,120,3.3333);r78=crop(400,180,3.7025)
l26=crop(0,640,1.9792);r26=crop(850,580,2.1111);l38=crop(0,230,2.96875);r38=crop(560,230,2.96875)
p1=crop(50,100,2.5795);p2=crop(730,100,2.714);p3=crop(730,560,2.714)
D='u11_diagram_side';B='u11_diagram_bottom';FR='u11_gal_96'
