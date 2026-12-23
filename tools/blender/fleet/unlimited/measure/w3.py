import sys; sys.argv=['x']
import w1; S=w1.S; import numpy as np
z=np.array([-4.4,-4,-3.5,-3,-2.5,-2,-1.4,-1,-.5,0,1,2,3,4,4.36]); np.set_printoptions(precision=3,suppress=True,linewidth=200)
print('fall',S._fall(z)); print('ridge',S._ridge(z)); print('deck edge',S.deck(S._breadth(z),z))
E=S.OUTER; s=np.linspace(0,E.length,24); print('outer len',E.length,'aft',S.AFT.length)
for k in range(5): print('knot',k); print(np.round(E.ribbon.knots[k](s),3)[::2].tolist())
print('aft'); s=np.linspace(0,S.AFT.length,14); [print(np.round(S.AFT.ribbon.knots[k](s),3).tolist()) for k in range(3)]
for w in (-.5,-.3,0,.8,1.8): print(w,'crown',np.round(S.crown(np.array([0,.5,1]),w),3).tolist(),'duct',np.round(S.duct(np.array([0,.5,1]),w),3).tolist(),'skirt',np.round(S.skirt(np.array([0,.5,1]),w),3).tolist())
for q in (0,.3,.6,1): print(q,np.round(S.saddle(np.array([0,.3,.6,1]),q),3).tolist())
