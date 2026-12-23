from lines import *
np.set_printoptions(suppress=True,precision=3)
a226=np.array([(560.5,1026.4),(615.8,1020.8),(671,1013.5),(744.7,1003.9),(818.4,996.5),(892,987.7),(965.8,980),(1039.5,971),(1094.7,964.1)])
sb=np.array([(296.3,1228),(346.8,1217.7),(389,1203.4),(452,1181),(523.7,1165.5),(586.8,1150),(650,1140),(709,1132.6),(860.5,1115.8),(1008,1099)])
pt=np.array([(1658,1212.6),(1602.6,1190.5),(1547.4,1173.2),(1492,1157.4),(1436.8,1140.8),(1400,1135.3)])[::-1]
def side(poly,p):
    """signed vertical distance of p to polyline y(x)"""
    return p[1]-np.interp(p[0],poly[:,0],poly[:,1])
def solve(z,poly96,sd):
    # unknown x,y at station z
    v=np.array([float(S.chine(z)[0]),float(S.chine(z)[1])])
    def F(v):
        P=np.array([v[0],v[1],z]); return np.array([side(a226,project('riva-226',P*[1,1,1])),side(poly96,project('riva-096',P*[sd,1,1]))])
    for _ in range(30):
        f=F(v); J=np.stack([(F(v+d)-f)/1e-4 for d in np.eye(2)*1e-4],1); v=v-np.linalg.solve(J,f)*.8
    return v
for z in (-1.2,-1.4,-1.6,-1.8,-2.0,-2.2,-2.4,-2.6):
    try: s1=solve(z,sb,1)
    except Exception as e: s1=[np.nan]*2
    try: s2=solve(z,pt,-1)
    except Exception as e: s2=[np.nan]*2
    print(z,'stbd',np.round(s1,3),'port',np.round(s2,3),'line',S.chine(z).round(3), 'proj', project('riva-226',np.array([*S.chine(z),z])).round(0))
