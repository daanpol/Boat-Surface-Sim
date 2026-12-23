import sys; sys.path.insert(0,__file__.rsplit('probes',1)[0])
from meter import *
A=[(618,561),(813,527),(931,517),(1230,508),(1388,534.5),(1575,582),(1817,661)]
B_=[(228,390),(487,350),(752,338),(1002,340),(1515,372),(1567,384),(1753,434),(1962,492)]
for a in A:
    for b in B_:
        X,e=tri((355,*a),(365,*b))
        if e<8 and .7<X[2]<2.2: print('355',a,'365',b,X,e)
for a in A:
    for b in [(103,185),(527,283),(1003,407)]:
        X,e=tri((355,*a),(377,*b))
        if e<8: print('355',a,'377',b,X,e)
# wheel
import numpy as np
print('hub 147', [meet(('147b',30,212),y=y) for y in (1.4,1.45,1.5)])
