import json,re,sys
DIR='dir' in sys.argv
src=open('marks.py').read(); exec(re.search(r"C=\{.*?\}\n",src,re.S).group(0))
T='''
hP3 hinge 145a 880 293 697 300
hP2 hinge 145c 255 240 55 248
hP1 hinge 145c 1487 181 1276 190
hS3 hinge 145b 893 1393 709 1390
hS2 hinge 145d 235 1484 35 1474
hS1 hinge 145d 1521 1528 1309 1518
hS1 hinge 141c 387 127 447 127
hS2 hinge 141c 770 134 831 134
hS3 hinge 141c 1148 140 1209 141
hP1 hinge 141c 395 999 456 998
hP2 hinge 141c 765 988 827 987
hP3 hinge 141c 1157 976 1218 975
cfS cleat 141a 255 446 335 444
cfP cleat 141a 255 522 335 522
cmS cleat 141b 607 92 688 92
cmP cleat 141b 609 969 691 968
cmP cleat 149b 982 79 830 78
cmS cleat 149b 984 1688 832 1688
'''
spans=[]
for l in T.strip().splitlines():
    n,g,c,xa,ya,xb,yb=l.split(); k,x0,y0,s=C[c]; f=lambda x,y:[round(x0+float(x)/s,2),round(y0+float(y)/s,2)]
    spans.append(['s'+n,g,k,f(xa,ya),f(xb,yb)])
start={'shP3':[-1.05,1.58,5.6],'shP2':[-1.05,1.66,4.6],'shP1':[-1.05,1.72,3.6],'shS3':[1.05,1.58,5.6],'shS2':[1.05,1.66,4.6],'shS1':[1.05,1.72,3.6],'scfS':[.09,1.63,-5.66],'scfP':[-.09,1.63,-5.66],'scmS':[1.09,1.68,-.57],'scmP':[-1.09,1.68,-.57]}
SHIFT=.120
for q in start.values(): q[1]=round(q[1]-SHIFT,3)
json.dump({'spans':spans,'group_of':{s[0]:s[1] for s in spans},'groups':{'hinge':{'size':.145,'tol':.003},'cleat':{'size':.2,'tol':.003}},'start':start,'centre_of':{'scfS':['cleatf',1],'scfP':['cleatf',-1],'scmS':['cleatm',1],'scmP':['cleatm',-1]},'shift':{'apache-139':150,'apache-143':300,'apache-145':150,'apache-387':60,'apache-064':60},
 'centre':{'hP1':'shP1','hP2':'shP2','hP3':'shP3','hS1':'shS1','hS2':'shS2','hS3':'shS3'},'same':[['apache-145','apache-149',.4]],'dirs':[['apache-141',0,.031,.008]] if DIR else []},open('extra.json','w'))
