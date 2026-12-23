"""shape.py against the measured points, sections as a table. Runs in Blender through run.mjs."""
import sys,json,hz,numpy as np
sys.path.insert(0,str(hz.paths.TOOLS/'fleet'/'warpath')); import shape as S
from kf import fair
p=json.load(open(hz.paths.TOOLS/'fleet'/'warpath'/'cameras.json'))['points']
rows=[]
for n in ('ribf','np_f','np_a','sunside','riba','cleatm','filler','cleatf','light','railF','railA','chock','Al1','E_b','E_t','cowlc','cowlo','lock_f','bar_i','bar_o','shS1_a','shP1_b','shS2_a','shP2_b','shS3_a','shP3_b','cleata','bpu','bpl'):
    x,y,z=p[n]; rows.append((n,round(1000*(y-float(S.top(x,z))))))
hz.log('height of the mark over the deck, mm: '+', '.join(f'{a} {b}' for a,b in rows))
for n in ('cap1','cap2','scS','scP','palm'):
    x,y,z=p[n]; u=fair.locate(S.deck_surface,np.array([y]),1,np.array([z]),0,.98)[0]; hz.log(n,'mark x %.3f, side x %.3f'%(abs(x),S.deck_surface(np.array([u]),np.array([z]))[0,0]))
for n in ('HuS','HlS','HuP','HlP','WS','WP','roS','roP','pS_fu','pS_al','pP_fu','pP_al','thS','thS2','arrS','arrP'):
    x,y,z=p[n]; u=fair.locate(S.TOPSIDE,np.array([y]),1,np.array([z]),0,S.TOPSIDE.at[-1])[0]; hz.log(n,'mark x %.3f, topside x %.3f'%(abs(x),S.TOPSIDE(np.array([u]),np.array([z]))[0,0]))
for z in (-5.6,-5,-4,-3,-2,-1,0,1,3,5,5.9):
    a=S.strake2(np.array([z]))[0]; b=S.strake1(np.array([z]))[0]; c=S.chine(np.array([z]))[0]; k=float(S.keel(z)); h=S.strake_height(z)
    hz.log('z %5.1f keel %.3f s2 %.3f %.3f s1 %.3f %.3f chine %.3f %.3f | deadrise in %.1f out %.1f'%(z,k,*a,*b,*c,np.degrees(np.arctan2(b[1]-k,b[0])),np.degrees(np.arctan2(c[1]-b[1]-h[0],c[0]-b[0]))))
