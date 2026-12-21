"""Sea Ray component photos. These measure local features only.
Datum positions are in metres, as authored in runabouts.spx and lofts.helm.
"""
from multiview import ROOT,data,project
import numpy as np,json
from scipy.optimize import least_squares
from math import sin,cos
def wind(s,h,u):
    a=1.47*u
    return (s*(1.089-.044*h)*sin(a),1.355+h*.267-.054*u*u*(1+h*.48),-1.289+h*.452+.574*(1-cos(a)))
base= [wind(s,h,u) for s in [1,-1] for h,u in [(1,.13),(1,.83),(0,.83),(0,.13)]]
ladder=[(x,.781,z) for x in [-.928,-.536] for z in [2.929,2.529,2.492,2.455]]+[(x,y,z) for x,y,z in
 [(-.93,.762,2.442),(-.534,.762,2.442),(-.534,.762,2.901),(-.93,.762,2.901)]]
bow=[(-.61,1.176,-2.324),(.61,1.176,-2.324),(.61,.976,-2.263),(-.61,.976,-2.263),
     (-.312,.991,-2.3),(.312,.991,-2.3),(.312,.991,-2.038),(-.312,.991,-2.038),
     (-.452,.972,-1.03),(.452,.972,-1.03),(-.795,1.049,-1.928),(.795,1.049,-1.928)]
locker=[(-.837,1.415,-.784),(-.409,1.415,-.784),(-.409,1.415,-.46),(-.837,1.415,-.46),
        (-.332,1.425,-.693),(-.387,1.425,-.693),(-.277,1.425,-.693),(-.332,1.425,-.748),(-.332,1.425,-.638)]
def dial(x,y,r):
    return [(x+dx*r,y+dy*r,.036) for dx,dy in [(0,0),(-1,0),(1,0),(0,1),(0,-1)]]
def box(x,y,w,h,z):
    return [(x+w*dx/2,y+h*dy/2,z) for dx,dy in [(-1,1),(1,1),(1,-1),(-1,-1)]]
console=box(0,.016,.26,.16,.031)+dial(-.201,.014,.068)+dial(.201,.014,.068)
audio=box(-.195,-.159,.318,.131,.028)+box(-.261,-.157,.159,.102,.043)+[(x,y,.04) for x,y in
       [(-.141,-.126),(-.088,-.126),(-.141,-.164),(-.088,-.164),(-.141,-.199)]]
back=[(x,y,1.864) for y in [1.224,1.008] for x in [.931,0,-.931]]+[(x,.925,z) for z in [1.775,1.192] for x in [.878,0,-.878]]
speaker=[(-.79,1.049,-1.928),(-.79,1.049,-1.834),(-.79,1.049,-2.022),(-.79,1.143,-1.928),(-.79,.955,-1.928),
        (-.802,1.033,-1.721),(-.77,1.04,-1.757),(-.748,1.102,-1.826),(-.769,1.174,-1.866),(-.8,1.204,-1.882)]
specs=[
 (56,'Folded ladder',157,32,ladder,'173224 132119 126111 120106 410180 292100 283096 272091 143117 278103 341153 198177'),
 (59,'Windscreen from foredeck',0,14,base,'198083 087089 047145 188151 306088 409093 446154 317153'),
 (63,'Walkthrough and helm',180,32,[base[4],base[5],base[7],base[0],base[1],base[3],(-.332,1.425,-.693),(.596,1.031,.037),(.997,1.069,.076),(.596,1.19,-.209)],'216041 079046 208075 311045 420066 295066 190082 359116 428127 347089'),
 (64,'Bow seating and speakers',180,25,bow,'154048 303047 321092 139093 192087 270087 276122 182121 155213 292207 056106 396106'),
 (67,'Bow seating close-up',180,43,bow[2:],'351074 131074 193063 291065 294112 184111 145231 315233 028092 448098'),
 (68,'Hinged glass and stay',0,30,[wind(-1,h,u) for h,u in [(1,.13),(1,.83),(0,.83),(0,.13),(.5,.13),(.5,.83)]]
     +[(-.274,1.39,-.672),(-.233,1.573,-.889)],'188044 382048 469199 241236 214134 421116 205200 211139'),
 (69,'Centre windscreen pane',0,29,[wind(s,h,.13) for s,h in [(1,1),(-1,1),(-1,0),(1,0),(1,.5),(-1,.5)]]
     +[wind(s,h,.28) for s,h in [(1,1),(1,0),(-1,1),(-1,0)]],'139049 356054 390230 107226 123138 375142 056044 015235 444057 481226'),
 (71,'Closed port locker and cup',140,44,locker,'211077 346132 227200 094113 363165 338160 392167 370152 356176'),
 (72,'Open locker rim and cup',144,45,locker,'158079 374137 283249 029158 427180 392170 459190 438159 416201'),
 (73,'Instrument panel',166,12,console,'191084 289074 297116 200135 159114 128114 191114 159089 159139 322093 302093 340093 322075 322109'),
 (75,'Audio and switch panel',187,4,audio,'056042 433048 359216 069238 071074 282074 284191 075199 324080 378081 297127 352125 333184'),
 (78,'Stern bench and bolster',0,15,back,'088062 209049 328053 083100 211101 337099 098126 206127 324123 110152 217154 308151'),
 (65,'Bow grille and grab handle',90,8,speaker,'287153 216154 351152 286097 286207 116177 137165 188129 231077 252056')]
from fairing import afterbody
def details():
    cage=json.loads((ROOT/'tools/sections.json').read_text())['sport']
    for number,label,az,el,xyz,marks in specs:
        k='spC-%03d'%number
        w,h=data[k]['dimensions']
        points=np.array([[int(m[:3]),int(m[3:])*h/w*5/3] for m in marks.split()])
        v=np.asarray(xyz,dtype=float)
        if number in (73,75):
            c,s=cos(-.32),sin(-.32)
            v=v@np.array([[1,0,0],[0,c,s],[0,-s,c]])
        else:v=afterbody(v,cage)
        v-=v.mean(axis=0)
        span=np.ptp(points,axis=0).max()
        size=np.ptp(v,axis=0).max()
        tol=span*.01
        p0=np.array([az,el,0,span/size,.28/size,*points.mean(axis=0)])
        margin=np.array([52,43,38,.85*span/size,1.05/size,.5*span,.5*span])
        lo=p0-margin;lo[4]=0
        hi=p0+margin
        hi[4]=min(hi[4],.81/max(np.linalg.norm(v,axis=1)))
        def difference(p):
            return (project(p,v)-points)/tol
        def objective(p):
            err=difference(p)
            return np.r_[(err*(1+np.linalg.norm(err,axis=1)[:,None])).ravel(),(p-p0)/margin]
        p=least_squares(objective,p0,x_scale='jac',bounds=(lo,hi),max_nfev=250).x
        err=np.linalg.norm(difference(p),axis=1)
        yield dict(key=k,boat='sport',detail=label,pose=p.tolist(),span=span,points=points.tolist(),match=project(p,v).tolist(),err=err.tolist(),worst=max(err))
if __name__=='__main__':
    for s in details():print(s['key'],s['detail'],round(s['worst'],2))
