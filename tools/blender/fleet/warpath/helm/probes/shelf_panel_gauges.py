import sys; sys.path.insert(0,__file__.rsplit('probes',1)[0])
from meter import *
S=np.array([PTS[k] for k in ('ppa0','ppa1','ppa2','ppa3','ppf0','ppf1','ppf2','ppf3','cpa0','cpa1','cpa2','cpa3','cpf0','cpf1','cpf2','cpf3','tpa0','tpa1','tpm0','tpm1','tpf0','tpf1','bpP','bpS','bsP_a','bsP_f','bsS_a','bsS_f')])
A=np.c_[np.ones(len(S)),S[:,0],S[:,0]**2,S[:,2]-2]
c,r,*_=np.linalg.lstsq(A,S[:,1],rcond=None); print('shelf y = %.4f %+.4f x %+.4f x2 %+.4f (z-2)'%tuple(c), 'rms mm',(1000*np.std(A@c-S[:,1])).round(1))
shelf=lambda x,z:c[0]+c[1]*x+c[2]*x*x+c[3]*(z-2)
print('shelf aft edge 147 port..stb', [meet(('147a',138,v),y=1.68) for v in (400,900,1500)],[meet(('147b',138,v),y=1.68) for v in (100,600,1000,1500)])
print('side walls 147: foot port', meet(('147a',700,348),y=1.66),meet(('147a',160,343),y=1.64),'top edge', meet(('147a',820,283),y=1.8),meet(('147a',140,291),y=1.75))
print('stb foot', meet(('147b',760,1608),y=1.66),meet(('147b',145,1618),y=1.64),'top',meet(('147b',840,1700),y=1.8),meet(('147b',145,1683),y=1.75))
print('side cap top port',PTS['sPt'],PTS['sPb'])
G=np.array([PTS[f'g{i}'] for i in range(2,20)])
print('compass flange C', meet(('147b',1491,230),y=1.92),'P',meet(('147a',1335,748),y=1.90),'S',meet(('147b',1358,1239),y=1.90))
print('fuel plate normal'); 
a,b,d=PTS['fpb0'],PTS['fpb2'],PTS['fpt2']; n=np.cross(b-a,d-b); print((n/np.linalg.norm(n)).round(3), np.linalg.norm(b-a),np.linalg.norm(d-b))
for i in range(2,20): print(i,PTS[f'g{i}'])
