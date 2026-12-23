from meas import *
S={'fin_tt':(77.9,830.8),'rod_t':(179.9,815.3),'root_l':(488.1,797.8),'str_i':(1385.9,805.8),'str_o':(1400.6,851.8),'mirror':(1017.4,656.5),'canb':(1347.2,803.2),'bag1':(517.9,854),'bag5':(854.2,799.5),'hac':(404.7,844.3)}
P={'fin_tt':(80.2,298.5),'rod_t':(183.7,311.3),'root_l':(491.9,324.9),'str_i':(1389.5,324),'str_o':(1404.3,277.6),'mirror':(1022.2,470.3),'canb':(1353.4,327.3),'hac':(409.8,282.2)}
C={'wsb':(1144.5,565),'lidf':(1007.5,565)}
O=[(X[n]*[1,1,1],uv,n) for n,uv in S.items()]+[(X[n]*[-1,1,1],uv,'-'+n) for n,uv in P.items()]+[(X[n],uv,n) for n,uv in C.items()]
A=np.array([o[0] for o in O]); u=np.array([o[1] for o in O],float)
def fit(A,u,lam=0):
    m,s=A.mean(0),A.std(0).mean(); q=(A-m)/s; um,us=u.mean(0),u.std(); v=(u-um)/us; R=[]
    for (x,y,z),(a,b) in zip(q,v): R+=[[x,y,z,1,0,0,0,0,-a*x,-a*y,-a*z,-a],[0,0,0,0,x,y,z,1,-b*x,-b*y,-b*z,-b]]
    R=np.array(R); rows=[R]
    if lam: rows.append(np.eye(12)[[0,5]]*lam) # little sideways mixing
    M=np.linalg.svd(np.vstack(rows))[2][-1].reshape(3,4)
    T=np.eye(4); T[:3,:3]/=s; T[:3,3]=-m/s; U=np.array([[us,0,um[0]],[0,us,um[1]],[0,0,1]]); return U@M@T
M=fit(A,u)
def pp(Q): h=np.c_[np.atleast_2d(Q),np.ones(len(np.atleast_2d(Q)))]@M.T; return h[:,:2]/h[:,2:]
keep=np.ones(len(A),bool)
for _ in range(3):
    e=np.linalg.norm(pp(A)-u,axis=1); keep=e<max(8,2.5*np.median(e)); M=fit(A[keep],u[keep])
e=np.linalg.norm(pp(A)-u,axis=1)
if __name__=='__main__': print('plan fit',[(o[2],round(float(x),1)) for o,x in zip(O,e)],keep.sum())
def at(uv,y,side=1):
    """x, z of a plan pixel at height y."""
    a,b=uv; r1=M[0]-a*M[2]; r2=M[1]-b*M[2]
    s=np.linalg.solve([[r1[0],r1[2]],[r2[0],r2[2]]],[-(r1[1]*y+r1[3]),-(r2[1]*y+r2[3])]); return np.array([s[0]*side,y,s[1]])
if __name__=='__main__':
    outS=[(1400.6,851.8),(1399,870),(1385,900),(1360,940),(1340,955),(1300,985),(1275,995),(1240,1010),(1200,1016),(1160,1021),(1100,1021),(1050,1018),(1010,1012),(970,1002),(960,990),(945,960),(930,940),(905,920),(880,908),(850,900),(780,887),(700,878),(600,863),(500,852),(420,845),(405,835),(402,775)]
    outP=[(1404.3,277.6),(1398,262),(1385,235),(1370,208),(1350,190),(1330,182),(1300,167),(1230,148),(1150,140),(1080,140),(1000,145),(947,150),(938,160),(925,177),(900,200),(880,212),(850,227),(800,234),(700,245),(600,256),(500,270),(410,283),(403,315)]
    yy=lambda uv: np.interp(uv[0],[400,900,1100,1400],[.40,.46,.48,.50])
    print('outline S');[print(uv,at(uv,yy(uv)).round(3)) for uv in outS]
    print('outline P');[print(uv,at(uv,yy(uv),-1).round(3)) for uv in outP]
    print('transom deck: ')
    for uv in ((438,595),(441.5,760),(442,720),(441,640),(416,350),(418,404),(442,455),(441,510)): print(uv,at(uv,.55).round(3))
    print('bullnose front, spar, canard edges')
    for uv in ((1083,700),(1083,790),(1109,340),(1111,490),(1153,790),(1197,790),(1155,335),(1198,330),(1240,795),(1348,800),(1246,330),(1353,330)): print(uv,at(uv,.6).round(3))
