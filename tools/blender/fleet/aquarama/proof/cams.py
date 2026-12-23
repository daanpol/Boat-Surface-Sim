import json, numpy as np
from pathlib import Path
from PIL import Image, ImageDraw
F=Path('C:/Claude Scratch/BoatSim/wt/boat-aquarama/tools/blender/fleet/aquarama')
CAM={k:v for k,v in json.loads((F/'cameras.json').read_text()).items() if isinstance(v,dict) and 'R' in v}
B=lambda P:np.stack([P[...,0],-P[...,2],P[...,1]],-1)
H=lambda P:np.stack([P[...,0],P[...,2],-P[...,1]],-1)
def project(k,P):
    c=CAM[k]; q=(B(np.asarray(P,float))-c['eye'])@np.asarray(c['R']).T
    return (np.stack([-q[...,0]/q[...,2],q[...,1]/q[...,2]],-1)*c['f']+c['c'])*c['size'][0]
def ray(k,uv):
    c=CAM[k]; y=(np.atleast_2d(np.asarray(uv,float))/c['size'][0]-c['c'])/c['f']
    d=np.stack([y[:,0],-y[:,1],-np.ones(len(y))],1)@np.asarray(c['R'])
    d=H(d); return H(np.asarray(c['eye'],float)), d/np.linalg.norm(d,axis=1,keepdims=True)
def on_plane(k,uv,axis,value):
    e,d=ray(k,uv); return e+d*((value-e[axis])/d[:,axis])[:,None]
def on(k,uv,f,lo,hi):
    """ray meets implicit surface f(P)=0 between distances"""
    e,d=ray(k,uv); out=[]
    for r in d:
        t=np.linspace(lo,hi,4000); v=f(e+r*t[:,None]); i=np.flatnonzero(v[:-1]*v[1:]<=0)
        out.append([np.nan]*3 if not len(i) else e+r*(t[i[0]]+(t[i[0]+1]-t[i[0]])*v[i[0]]/(v[i[0]]-v[i[0]+1])))
    return np.array(out)
def tri(picks,mirror={}):
    A=np.zeros((3,3));b=np.zeros(3)
    for p,s in ((picks,1),(mirror,-1)):
        for k,uv in p.items():
            e,d=ray(k,[uv]); d=d[0]*[s,1,1]; e=e*[s,1,1]
            M=(np.eye(3)-np.outer(d,d))*(CAM[k]['f']/np.linalg.norm(e))**2; A+=M;b+=M@e
    X=np.linalg.solve(A,b)
    err={k+('' if s>0 else 'p'):round(float(np.linalg.norm(project(k,X*[s,1,1])-uv)),1) for p,s in ((picks,1),(mirror,-1)) for k,uv in p.items()}
    return X.round(3),err
def photo(k):
    for r in ('C:/ChatGPT/Boat Sim/References/KEEL35/aquarama','C:/Claude Scratch/BoatSim/refs/aquarama'):
        for f in Path(r).rglob(k+'.*'): return f
