"""Bundle adjustment of marks.json with extra knowledge: equal part sizes, equal camera attitude. Writes cameras.json."""
import json,sys,os,glob
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro
from scipy.sparse import lil_matrix
WT='C:/Claude Scratch/BoatSim/wt/boat-warpath/tools/blender/fleet/warpath/'
from PIL import Image
PH={os.path.basename(f)[:-4]:f for f in glob.glob('C:/ChatGPT/Boat Sim/References/KEEL35/warpath/*/*.jpg')}
D=json.load(open(WT+'marks.json')); prev=json.load(open(WT+'cameras.json'))
if '-r' in sys.argv: _b=json.load(open('ba.json')); prev={**_b['cams'],'points':_b['points']}
W=2048/12.5
ext=json.load(open('extra.json'))     # {"spans":[[name,group,photo,[x,y],[x,y]],...]}
keys=list(D['photos']); size={k:Image.open(PH[k]).size for k in keys}
names=sorted({n for p in D['photos'].values() for q in ('starboard','port','free') for n in p.get(q,{})})
spans=sorted({s[0] for s in ext['spans']}); names+= [s+e for s in spans for e in ('_a','_b')]
ix={n:i for i,n in enumerate(names)}
rows=[]
for c,k in enumerate(keys):
    for q,sg in (('starboard',1),('port',-1),('free',1)):
        for n,uv in D['photos'][k].get(q,{}).items(): rows.append((c,ix[n],ix[n],sg,*uv))
drop=set()
for nm,g,k,a,b in ext['spans']:
    c=keys.index(k); rows.append((c,ix[nm+'_a'],ix[nm+'_a'],1,*a)); rows.append((c,ix[nm+'_b'],ix[nm+'_b'],1,*b))
centre=ext.get('centre',{})   # centre mark name -> span
rows=[(c,ix[centre[names[i]]+'_a'],ix[centre[names[i]]+'_b'],s,u,v) if names[i] in centre else (c,i,j,s,u,v) for c,i,j,s,u,v in rows]
R=np.array(rows,float); cam=R[:,0].astype(int); ia=R[:,1].astype(int); ib=R[:,2].astype(int); sg=R[:,3]; uv=R[:,4:]
flip=np.stack([sg,np.ones_like(sg),np.ones_like(sg)],1)
B=np.array([[1.,0,0],[0,0,-1],[0,1,0]])
NP=9
C0=np.zeros((len(keys),NP)); lens=np.zeros(len(keys))
for c,k in enumerate(keys):
    w,h=size[k]; q=prev[k]; M=np.array(q['R']); r=np.stack([B.T@M[0],-(B.T@M[1]),-(B.T@M[2])])
    C0[c,7:9]=[(q['c'][0]-.5)*w/100,(q['c'][1]-h/w/2)*w/100]; C0[c,:7]=[*Ro.from_matrix(r).as_rotvec(),*(B.T@np.array(q['eye'])),np.log(q['f']*w)]
    lens[c]=np.log(D['photos'][k]['lens']*np.hypot(w,h)/43.267)
slack=np.array([.25 if D['photos'][k].get('about') else .01 for k in keys])
shift=np.array([ext['shift'].get(k,8.) for k in keys])
X0=np.zeros((len(names),3)); st=D['start']
for n,i in ix.items():
    if n in prev['points']: X0[i]=prev['points'][n]
    elif n in st: X0[i]=st[n]
    else:
        s=n[:-2]; base=ext['start'][s]; X0[i]=np.array(base)+[0,0,-.07 if n.endswith('_a') else .07]
half=np.array([[size[k][0]/2,size[k][1]/2] for k in keys])
fix=[(ix[n],a,v) for n,p in D['fixed'].items() if n in ix for a,v in enumerate(p) if v is not None]
groups=ext['groups']; gs=list(groups)
same=[(keys.index(a),keys.index(b),deg) for a,b,deg in ext.get('same',[])]
dirs=[(keys.index(k),*v) for k,*v in ext.get('dirs',[])]
nc,nx=C0.size,X0.size
def unpack(p): return p[:nc].reshape(-1,NP),p[nc:nc+nx].reshape(-1,3),p[nc+nx:]
def proj(C,X):
    P=(X[ia]+X[ib])/2*flip; M=Ro.from_rotvec(C[:,:3]).as_matrix()[cam]
    d=np.einsum('nij,nj->ni',M,P-C[cam,3:6]); return d[:,:2]/d[:,2:]*np.exp(C[cam,6:7])+half[cam]+C[cam,7:9]*100
def resid(p,robust=True):
    C,X,g=unpack(p); e=proj(C,X)-uv; s=np.linalg.norm(e,axis=1); f=2.5
    w=np.sqrt(2*f*f*(np.sqrt(1+(s/f)**2)-1))/np.maximum(s,1e-9) if robust else 1
    return np.concatenate([(e*np.atleast_1d(w)[:,None]).ravel(),prior(p)])
def prior(p):
    C,X,g=unpack(p); out=[(C[:,6]-lens)/slack,(C[:,7:9]*100/shift[:,None]).ravel()]
    out.append(np.array([(X[i,a]-v)*2000 for i,a,v in fix])); out.append(((X-X0)*.03).ravel())
    for nm in spans:
        gr=ext['group_of'][nm]; d=X[ix[nm+'_b']]-X[ix[nm+'_a']]
        out.append(np.array([(np.linalg.norm(d)-g[gs.index(gr)])/groups[gr]['tol'],d[0]/.02]))
        t=ext['centre_of'].get(nm)
        if t: out.append(((X[ix[nm+'_b']]+X[ix[nm+'_a']])/2-X[ix[t[0]]]*[t[1],1,1])/.006)
    M=Ro.from_rotvec(C[:,:3]).as_matrix()
    for a,b,deg in same: out.append((M[a,2]-M[b,2])[[0,2]]/np.radians(deg))
    for a,fx,fz,tol in dirs: out.append((M[a,2][[0,2]]-[fx,fz])/tol)
    return np.concatenate(out)
p=np.r_[C0.ravel(),X0.ravel(),[groups[g]['size'] for g in gs]]
n=len(p); r0=resid(p)
def jac(p):
    # grouped forward differences: cameras touch their own rows, points their own rows
    r=resid(p); J=np.zeros((len(r),len(p))); h=1e-6; m=2*len(rows)
    for k in range(NP):
        q=p.copy(); q[k:nc:NP]+=h; d=(resid(q)-r)/h
        for c in range(len(keys)):
            i=np.flatnonzero(cam==c); rr=np.r_[2*i,2*i+1]; J[rr,NP*c+k]=d[rr]
    for a in range(3):
        q=p.copy(); q[nc+a:nc+nx:3]+=h; d=(resid(q)-r)/h   # every row sees at most two points of one span
        for t in range(len(rows)):
            for u in (2*t,2*t+1):
                if ia[t]==ib[t]: J[u,nc+3*ia[t]+a]=d[u]
                else: J[u,nc+3*ia[t]+a]=J[u,nc+3*ib[t]+a]=d[u]/2
    # priors: few rows, plain differences
    for v in range(len(p)):
        q=p.copy(); q[v]+=h; J[m:,v]=(prior(q)-r[m:])/h
    return J
sol=least_squares(resid,p,jac=jac,x_scale='jac',max_nfev=150,ftol=1e-9,xtol=1e-9)
C,X,g=unpack(sol.x); e=np.linalg.norm(proj(C,X)-uv,axis=1)
print('cost',round(sol.cost,1),'median %.2f px, 90%% %.1f'%(np.median(e),np.percentile(e,90)),'nfev',sol.nfev,{a:round(b,4) for a,b in zip(gs,g)})
for c,k in enumerate(keys):
    m=np.flatnonzero(cam==c); M=Ro.from_rotvec(C[c,:3]).as_matrix(); f=M[2]
    print(f"  {k}: eye {C[c,3:6].round(2).tolist()} lens {np.exp(C[c,6])/np.hypot(*size[k])*43.267:.1f} pitch {np.degrees(np.arcsin(f[1])):.1f} fz {f[2]:.3f}  pp {(C[c,7:9]*100).round().tolist()} med {np.median(e[m]):.1f} worst",', '.join(f"{names[ia[i]]} {e[i]:.0f}" for i in m[np.argsort(-e[m])][:4]))
if '-q' not in sys.argv:
    for i in np.argsort(X[:,2]): print(f"  {names[i]:8} {X[i].round(3).tolist()}  {int(((ia==i)|(ib==i)).sum())}")
cams={}
for c,k in enumerate(keys):
    M=Ro.from_rotvec(C[c,:3]).as_matrix(); w,h=size[k]
    cams[k]={'R':np.stack([B@M[0],-(B@M[1]),-(B@M[2])]).round(7).tolist(),'eye':(B@C[c,3:6]).round(4).tolist(),'f':round(float(np.exp(C[c,6])/w),5),'c':[round(.5+C[c,7]*100/w,5),round(h/w/2+C[c,8]*100/w,5)],'size':[w,h]}
json.dump({'cams':cams,'points':{n:X[i].round(4).tolist() for n,i in ix.items()}},open('ba.json','w'))
