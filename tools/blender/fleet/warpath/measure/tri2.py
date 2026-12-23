from cv import *
import re,json
src=open('marks.py').read(); exec(re.search(r"C=\{.*?\}\n",src,re.S).group(0))
C.update({'213k3':('apache-213',1180,580,1900/780),'207k1':('apache-207',200,760,1900/700)})
L={k:np.array(v) for k,v in json.load(open('lines.json')).items()}
def tri(name,*m):
    A=np.zeros((3,3)); b=np.zeros(3); o=[]
    for c,X,Y,*s in m:
        s=s[0] if s else 1; k,x0,y0,q=C[c]; uv=np.array([[x0+X/q,y0+Y/q]]); e,d=eye(k)*[s,1,1],ray(k,uv)[0]*[s,1,1]; M=np.eye(3)-np.outer(d,d); w=(CAM[k]['f']/2)**2; A+=M*w; b+=M@e*w; o.append((k,uv[0],s))
    P=np.linalg.solve(A,b); err=[round(float(np.linalg.norm(project(k,(P*[s,1,1])[None])[0]-uv)),1) for k,uv,s in o]; print(f'{name:26}',P.round(3),'px',err); return P
tri('cowl apex',('207a',1640,120),('213b',1398,17),('064a',1437,110),('149a',1590,877))
tri('cowl apex 207 064 149',('207a',1640,120),('064a',1437,110),('149a',1590,877))
tri('blue wing aft end',('207a',818,346),('327b',1002,153),('213c',510,185,-1),('064a',1403,327,-1),('301a',665,373,-1))
def on_side(c,X,Y,s):
    """ray against the ruled surface chine - sheer: z, share of the height"""
    k,x0,y0,q=C[c]; e,d=eye(k)*[s,1,1],ray(k,np.array([[x0+X/q,y0+Y/q]]))[0]*[s,1,1]; best=None
    for z in np.linspace(-5.8,6,2400):
        P=e+d*(z-e[2])/d[2]; a=np.array([np.interp(z,L['chine'][:,2],L['chine'][:,i]) for i in (0,1)]); b=np.array([np.interp(z,L['sheer'][:,2],L['sheer'][:,i]) for i in (0,1)])
        t=(P[:2]-a)@(b-a)/((b-a)@(b-a)); f=np.linalg.norm(P[:2]-a-(b-a)*t)
        if -.1<t<1.1 and (best is None or f<best[0]): best=(f,z,t,P[1])
    return best
for lab,c,s,pts in (('knuckle','207b',1,[(125,650),(660,553),(1000,520),(1200,485)]),('knuckle','223b',-1,[(230,870),(500,960),(860,1092),(1290,1300),(1400,1345)]),('knuckle','213b',-1,[(140,360),(620,408)])):
    for X,Y in pts: print(lab,c,'z %.2f share %.3f y %.3f (gap %.3f)'%(*on_side(c,X,Y,s)[1:],on_side(c,X,Y,s)[0]))
def crease(c,s,pts,x):
    k,x0,y0,q=C[c]
    for X,Y in pts:
        P=on_plane(k,np.array([[x0+X/q,y0+Y/q]]),0,s*x)[0]; print('  %s z %.2f y %.3f'%(c,P[2],P[1]))
print('top edge of the side (x 1.075)'); crease('327b',1,[(1830,247),(1700,195),(1550,140),(1440,107),(1002,153),(700,175),(300,192),(0,205)],1.075); crease('213c',-1,[(165,100),(510,185),(900,258),(1040,280),(1540,373),(1650,398)],1.075); crease('327a',1,[(870,243),(1200,232),(1890,202)],1.075)
