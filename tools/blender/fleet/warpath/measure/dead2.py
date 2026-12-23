from cv import *
import json
p=CAM['points']; print({k:p[k] for k in ('kt','tb','sc','su','dri','corner','tip','stemA','tabpin','cowlc','cowlo','cowlt','cowla','bar_i','bar_o','lock_f','filler','cleatm')})
P=np.array([p[k] for k in ('tb','sc','su')]+[[p['dri'][0],p['dri'][1],p['dri'][2]-.03]]); b,a=np.polyfit(P[:,1],P[:,2],1); print('transom plane z = %.3f + %.3f y'%(a,b))
k='apache-445'; e=eye(k)
for dz in (0,-.05,-.10,-.15,-.20):
  r=[]
  for pts in ([(465,525),(600,590),(745,660)],[(1237,803)],[(1560,640),(1720,565),(1900,480)]):
    uv=np.array(pts,float)/2.5+[0,580]; d=ray(k,uv); t=(a+dz+b*e[1]-e[2])/(d[:,2]-b*d[:,1]); r.append(e+d*t[:,None])
  L,K,R=r; sl=np.polyfit(L[:,0],L[:,1],1); sr=np.polyfit(R[:,0],R[:,1],1); x=(sr[1]-sl[1])/(sl[0]-sr[0])
  print('dz %.2f keel mark %s | port slope %.1f deg, stbd %.1f deg, edges meet at x %.3f y %.3f, port edge y at x=-.7: %.3f stbd at .7: %.3f'%(dz,K[0].round(3),np.degrees(np.arctan(-sl[0])),np.degrees(np.arctan(sr[0])),x,sl[0]*x+sl[1],sl[0]*-.7+sl[1],sr[0]*.7+sr[1]))
