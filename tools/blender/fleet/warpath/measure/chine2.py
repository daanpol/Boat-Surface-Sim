from obs import *
C.update({'301y1':('apache-301',600,780,3.8),'301y2':('apache-301',1060,980,3.8)})
chine2=chine+[O(-1,'301y1','380 440;760 555;1140 668;1520 785;1900 893',reach=3),O(-1,'301y2','0 97;400 225;912 373;1480 553;1900 675',reach=3)]
s1b=s1+[O(-1,'301y1','800 602;1140 705;1520 835;1900 945',reach=3),O(-1,'301y2','0 143;400 265;800 385;1300 540;1900 742',reach=3)]
A=json.load(open('lines.json')); f=lambda n:(lambda z:tuple(np.interp(z,np.array(A[n])[:,2],np.array(A[n])[:,i]) for i in (0,1)))
c=curve('chine',chine2,-5.80,6.037,n=14,stiff=.01,stiffx=.03,start=f('chine'),fixed=[(-5.80,0,1.07,1),(6.037,1.088,.494,1)])
show(c,.5)
s=curve('strake 1 low',s1b,-5.45,5.98,n=13,stiff=.01,stiffx=.06,start=f('s1'),fixed=[(5.98,.732,.333,.7)])
show(s,1)
