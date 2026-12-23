import json,numpy as np
J='C:/Claude Scratch/BoatSim/wt/boat-geico/tools/blender/fleet/geico/cameras.json'
C=json.load(open(J)); PT=C.get('points',{})
def b(p): p=np.atleast_2d(np.asarray(p,float)); return np.stack([p[:,0],-p[:,2],p[:,1]],1)
def h(p): p=np.atleast_2d(p); return np.stack([p[:,0],p[:,2],-p[:,1]],1)
def project(k,p):
    c=C[k]; R=np.array(c['R']); d=(b(p)-np.array(c['eye']))@R.T; W=c['size'][0]
    u=c['c'][0]+c['f']*d[:,0]/-d[:,2]; v=c['c'][1]-c['f']*d[:,1]/-d[:,2]
    return np.stack([u,v],1)*W
def ray(k,uv):
    c=C[k]; W=c['size'][0]; uv=np.atleast_2d(uv)/W; R=np.array(c['R'])
    d=np.stack([(uv[:,0]-c['c'][0])/c['f'],-(uv[:,1]-c['c'][1])/c['f'],-np.ones(len(uv))],1)@R
    return h(np.array(c['eye'])[None])[0],h(d)
def plane(k,uv,axis,val):
    e,d=ray(k,uv); val=np.broadcast_to(val,len(d)); return e+d*((val-e[axis])/d[:,axis])[:,None]
def tri(obs):
    A=np.zeros((3,3)); B=np.zeros(3)
    for k,uv,s in obs:
        e,d=ray(k,uv); d=d[0]/np.linalg.norm(d[0]); f=np.array([s,1,1]); e=e*f; d=d*f; M=np.eye(3)-np.outer(d,d); A+=M; B+=M@e
    return np.linalg.solve(A,B)
