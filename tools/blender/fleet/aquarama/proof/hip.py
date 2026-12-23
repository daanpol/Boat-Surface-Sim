from cams import *
s=lambda x,y:(150+x/1.2496,700+y/1.2496)      # IMG_2973 crop as displayed
P=lambda Z:np.interp(Z,[2.71,3.0,3.483,3.61,3.70,3.80,3.99,4.26,4.40],[1.177,1.13,1.082,1.06,1.02,.96,.85,.64,.55])
hip=[(1015,1040),(1040,1110),(1060,1180),(1085,1260),(1110,1340),(1130,1410),(1150,1480),(1175,1570),(1195,1650),(1200,1710)]
for drop in (0,.03,.06):
    print('hip on profile minus',drop); print(on('IMG_2973-scaled',[s(*p) for p in hip],lambda Q:Q[:,1]-(P(Q[:,2])-drop),.8,4).round(3).tolist())
# rear view 188: outline of slope against the side, starboard
u=lambda x,y:(x/1.6337,520+y/1.6337)
h2=[(1590,810),(1625,870),(1660,950),(1690,1040),(1720,1130),(1750,1220),(1775,1290)]
for drop in (0,.03,.06):
    print('188 minus',drop,on('riva-188',[u(*p) for p in h2],lambda Q:Q[:,1]-(P(Q[:,2])-drop),4,9).round(3).tolist())
# tail rim outline (chrome rail outer edge) at y .5
rim=[(272,1765),(330,1800),(568,1853),(700,1858),(840,1853),(960,1835),(1060,1800),(1130,1755),(1185,1715),(1230,1660),(1260,1590),(1275,1500),(1283,1390),(1280,1250),(1265,1100),(1245,950)]
rimp=[(272,1765),(180,1715),(100,1650),(50,1590),(20,1520),(12,1460),(20,1390)]
print('rim stbd',on_plane('IMG_2973-scaled',[s(*p) for p in rim],1,.50).round(3).tolist())
print('rim port',on_plane('IMG_2973-scaled',[s(*p) for p in rimp],1,.50).round(3).tolist())
