from cv import *
import re,json
src=open('marks.py').read(); exec(re.search(r"C=\{.*?\}\n",src,re.S).group(0))
def pl(c,pts,ax,v):
    k,x0,y0,s=C[c]; return on_plane(k,np.array(pts,float)/s+[x0,y0],ax,v).round(3).tolist()
print('stem 207c (z,y)',[(p[2],p[1]) for p in pl('207c',[(1765,165),(1700,250),(1640,335),(1560,445),(1477,567),(1400,660)],0,0)])
print('stem 223a',[(p[2],p[1]) for p in pl('223a',[(60,415),(150,535),(230,640),(300,735),(467,940)],0,0)])
print('bow outline S 141a',[(p[2],p[0]) for p in pl('141a',[(58,476),(100,445),(160,408),(215,373),(300,325),(435,262)],1,1.50)])
print('bow outline P 141a',[(p[2],p[0]) for p in pl('141a',[(58,490),(100,518),(160,552),(235,592),(300,630),(435,705)],1,1.50)])
print('aft windows P (x,y) z=5.71',[(p[0],p[1]) for p in pl('301b',[(935,118),(1200,140),(1222,160),(1220,290),(930,275),(1262,142),(1488,170),(1503,185),(1505,308),(1258,292),(898,70),(890,310),(1522,135),(1530,300)],2,5.71)])
print('box inner base',pl('145b',[(545,68),(1200,65)],1,1.52), 'box outer base?',pl('145b',[(561,1290)],1,1.47))
print('front panel base S',pl('145d',[(1168,212),(1635,205),(1632,1383)],1,1.63))
print('rail thickness 145b',pl('145b',[(700,1500),(700,1513)],1,1.24))
k='apache-207'; 
for X in (300,900,1400): 
    c='207c'; ys={300:(116,172),900:(96,152),1400:(97,158)}[X]; print('rail height at',X,[(round(p[2],2),p[1]) for y in ys for p in pl(c,[(X,y)],0,{300:.95,900:.72,1400:.45}[X])])
for n in ('Al1','E_b','E_t','riba','ribf','np_f','np_a','sunside','cleatf','light','railF','railA','chock','cap1','cap2','scS','scP','palm','thS','thP','thS2','roS','roP','e1','e2','e3','e4','tl','oPo','oPi','oSi','oSo','cabP','cabS','dplP','dplS','dri','tabpin','ramtop','rambot','boxfu','boxaft','bpu','bpl','cleata'): print(n,CAM['points'].get(n),end='  ')
