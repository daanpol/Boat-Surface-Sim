"""Crop readings to marks.json. Every crop: x0, y0, scale; readings are pixels of the crop picture."""
import json
S=lambda w,W:W/w
C={ '141a':('apache-141',40,540,1900/700),'141b':('apache-141',700,520,1900/700),'141c':('apache-141',1380,520,1900/660),
 '145a':('apache-145',380,140,1900/680),'145b':('apache-145',380,640,1900/680),'145c':('apache-145',1040,140,1900/660),'145d':('apache-145',1040,640,1900/660),
 '149a':('apache-149',0,360,1900/700),'149b':('apache-149',680,360,1900/700),'149c':('apache-149',1350,360,1900/698),
 '139a':('apache-139',1040,380,1900/560),'139c':('apache-139',560,640,1900/600),
 '143a':('apache-143',620,320,3.8),'143b':('apache-143',760,600,1900/560),
 '207a':('apache-207',200,420,1900/700),'207b':('apache-207',820,440,1900/600),'207c':('apache-207',1300,420,1900/580),
 '213a':('apache-213',180,400,1900/680),'213b':('apache-213',700,400,1900/680),'213c':('apache-213',1280,400,1900/680),
 '327a':('apache-327',40,620,1900/660),'327b':('apache-327',680,620,1900/660),'327c':('apache-327',1300,640,1900/660),
 '064a':('apache-064',120,540,1900/940),'064b':('apache-064',1000,540,1900/860),
 '301a':('apache-301',440,380,1900/800),'301b':('apache-301',1080,340,1900/968),
 '439a':('apache-439',620,60,1900/720),'439b':('apache-439',1240,20,1900/808),'439c':('apache-439',1000,600,1900/900),'445a':('apache-445',400,0,1900/700),'445b':('apache-445',0,580,2.5),'387a':('apache-387',440,580,1900/620),'387b':('apache-387',940,580,1900/560),'145':('apache-145',0,0,1.),
 '223a':('apache-223',80,20,1900/980),'223b':('apache-223',1000,260,1900/700)}
R='''
141a f tip 50 483, light 132 485, railF 228 484
141a s cleatf 295 445, np_f 1220 233, np_a 1677 231, ribf 625 226, chock 222 378, footB 1187 457, footC 1718 461
141a p cleatf 295 522, np_f 1221 728, np_a 1678 728, ribf 620 745, chock 227 588, footB 1190 507, footC 1720 500
141b f railA 795 533, sunF 184 530, sunA 457 530, filler 773 96, cowlc 1165 527, Al1 1003 142, E_t 1112 906, E_b 1008 912
141b s cleatm 647 92, sunside 320 300, riba 775 275, cowlo 1227 90, footD 360 512
141b p cleatm 649 969, sunside 320 764, riba 775 795, cowlo 1228 970, footD 362 551
141c s lock_f 345 540, cleata 1363 140, corner 1407 90, bar_o 344 229, bar_i 350 457
141c f hS1 415 127, hS2 800 134, hS3 1178 140
141c p lock_f 346 584, cleata 1366 971, corner 1414 1027, bar_i 348 671, bar_o 347 898
141c f hP1 425 999, hP2 796 988, hP3 1187 976
145a p corner 72 238, cleata 227 364, boxaft 561 400
145a f hP3 787 298
145b s corner 72 1475, cleata 228 1340, boxaft 561 1257
145b f hS3 803 1388
145c p bar_o 1665 508, bar_i 1672 1223
145c f hP2 154 245, hP1 1384 185
145d s bar_i 1677 462, bar_o 1676 1187, lock_f 1694 202
145d f hS2 135 1480, hS1 1418 1524
145d p lock_f 1690 60
149a f cowlc 1760 878
149a p cowlo 1657 58
149a s cowlo 1657 1697
149b f railA 627 877, sunF 1759 877, sunA 1250 877, filler 676 1680, Al1 246 1601, E_b 238 175, E_t 32 182
149b p cleatm 906 78, sunside 1505 452, riba 672 405, footD 1424 841
149b s cleatm 906 1688, sunside 1507 1308, riba 665 1360, footD 1424 920
149c p np_a 497 413, np_f 1358 411, footC 417 841, footB 1408 824
149c s np_a 493 1343, np_f 1358 1343, footC 417 918, footB 1408 935
139a f scP 1209 978, railA 530 1008, E_b 947 1050, E_t 990 988, Al1 358 805, cowlc 728 800, filler 190 907
139a p corner 1893 517, boxaft 1778 425, cowlo 1105 945, cap1 1533 735, cap2 1708 610
139a f hP1 1527 680, hP2 1655 592, hP3 1780 505
139a s boxaft 1285 265
139c f tip 225 1440, light 316 1370, railF 402 1298
139c p cleatf 495 1272, np_f 1395 803, np_a 1680 592, ribf 950 1175, chock 480 1360
139c s cleatf 440 1225, np_f 1032 595, np_a 1322 402, ribf 562 900, cleatm 1625 65, chock 318 1240
139c f arrP 583 1388, pP_fu 1478 955, pP_fl 1520 1097, pP_au 1822 737, pP_al 1860 900
143a f railA 1113 983, Al1 537 942, E_b 1518 793, E_t 1481 712, filler 536 1140
143a s cowlo 418 776, cleatm 562 1213, boxaft 157 142
143a f hS1 242 457, hS2 178 347, hS3 120 245
143a p cowlo 1505 627, cleatm 1740 1030, boxaft 897 50
143b f light 1573 1690, railF 1512 1583, tip 1630 1812, arrS 1282 1670, nlS 620 1235, nuS 605 1148
143b s np_a 497 492, np_f 655 775, cleatf 1412 1515, ribf 895 1273
143b p np_a 1140 378, np_f 1332 655, cleatf 1530 1497, ribf 1682 1125
207a s corner 80 752, cowlo 1045 220, cowlt 1027 143, cowla 818 346, cap1 526 535, cap2 321 612, boxaft 288 520, boxfu 588 385, palm 997 336
207a f scS 915 424, roS 231 913, WS 372 775, HuS 1325 575, HlS 1352 838, thS 1213 452
207b f pS_au 175 262, pS_fu 712 188, pS_fl 668 985, pS_al 112 1088, nuS 1087 429, nlS 1138 600
207c f tip 1800 130, light 1620 100, railF 1467 100, arrS 1097 397, stemA 1477 567
207c s chock 1235 90
213a f tip 60 145, light 168 128, railF 272 122, arrP 437 271, nuP 1230 297, nlP 1214 380, stemA 262 348
213a p chock 342 118
213b f pP_fu 88 160, pP_fl 170 590, pP_au 572 183, pP_al 672 650, WP 1350 375
213b p palm 1850 190
213c p corner 1770 490, boxaft 1543 293, boxfu 1000 197, cowlt 215 38, cowla 510 185, cowlo 165 100, palm 226 190, cap1 972 316, cap2 1342 380
213c f scP 365 258, roP 1512 635, HuP 1262 518, HlP 1240 697, thP 1707 533
327a s corner 650 370, boxaft 990 133, cap2 1497 268
327a f roS 1170 565, WS 1690 455
327b s cap1 325 245, cowlt 1372 36, cowlo 1440 107, cowla 1002 153, palm 1407 187, boxfu 138 93
327b f scS 1277 239, thS 1857 316
327c f HuS 230 352, HlS 215 530, pS_au 852 230, pS_fu 1225 235, pS_fl 1060 592, pS_al 683 636, nuS 1382 363, nlS 1355 438, arrS 1725 365, tip 1845 300, thS 72 258
064a f scP 1247 374, tip 3 55, pP_fu 190 150, pP_au 362 185, pP_al 463 498, WP 778 398
064a p palm 1148 300, cowlt 1185 167, cowlo 1135 228, cowla 1403 327, cap1 1832 522, cleatm 775 256
064b p cap1 57 570, cap2 562 725, boxaft 1060 680, boxfu 240 450, corner 1240 1000, cleata 1192 908
064b f hP3 950 777, hP2 508 640, hP1 143 530
064b s boxaft 1524 563, corner 1805 812, cleata 1700 745
064b f thP 1123 1038, HuP 408 872, HlP 380 1050
301a p cowlt 518 258, cowlo 480 355, cowla 665 373, cap1 993 452, cap2 1583 440, boxfu 1302 173, palm 467 455
301a f scP 517 516, HuP 1365 823, HlP 1380 1250
301b p corner 1232 588, boxaft 898 70, cleata 1175 430
301b f roP 412 1032, thP 987 747
223a f tip 25 370, arrP 868 803, stemA 467 940
223a p chock 700 412
223b f nuP 424 848, nlP 378 1035, pP_fu 825 682, pP_al 1270 1705, pP_au 1215 905, pP_fl 862 1550
223b p cowlo 1655 1142, cowlt 1640 1085
439a f e1 288 298, e2 717 234, e3 900 224, tl 1060 625, oPo 718 645, oPi 808 648, oSi 1268 684, oSo 1400 692
439a p dri 175 722
439a f cabP 915 738, dplP 770 755
439a f cabS 1533 815, dplS 1490 822
439b s corner 1625 610, cleata 1497 287, bpu 1145 38, bpl 650 500, dri 1272 1000
439b f e4 172 282, thS2 1748 888
439c s tb 1725 825, tabpin 1680 695, ramtop 1178 97, rambot 968 790
445a f oPo 480 45, oPi 648 78, oSi 1340 232, oSo 1475 263, tl 990 122
445a f cabP 830 230, dplP 375 198
445a f cabS 1615 405, dplS 1443 403
445b f kt 1237 803
445b p sc 170 355, su 175 235
387a p corner 85 535, cleata 337 357, bpu 685 185, bpl 440 600, dri 240 705
387a f dplP 980 912, cabP 1165 970
387a f e1 512 600, e2 985 683, e3 1208 787, oPo 963 873, oPi 1053 900, tl 1297 925, oSi 1518 1045, oSo 1620 1088
387a f dplS 1680 1125
387b f e4 515 1110
387b s bpu 1120 692, bpl 890 1293, corner 1600 1550, cleata 1432 1128, dri 1355 1650
387b f cabS 235 1283
301b p tb 1030 1622, tabpin 1088 1513, ramtop 1483 1140, rambot 1783 1632, dri 1310 822, bpu 1213 300, bpl 1640 553, sc 1300 1750, su 1307 1690
064b p bpu 1190 797, bpl 1345 948, dri 1237 1077
064b s bpu 1587 685
064b f e1 1425 893, e2 1515 850, e3 1590 830, e4 1715 787
145a p bpu 388 618
145b s bpu 380 1073
145 f e1 335 430, e2 358 600, e3 341 686, e4 355 927
213c p tb 1695 787
327a s tb 790 757
327a f thS2 776 427
'''
part={'s':'starboard','p':'port','f':'free'}
ph={}
for line in R.strip().splitlines():
    if not line.strip(): continue
    c,p,rest=line.split(' ',2)
    key,x0,y0,k=C[c]
    for it in filter(str.strip,rest.split(',')):
        n,X,Y=it.split()
        d=ph.setdefault(key,{}).setdefault(part[p],{})
        if n in d: continue
        d[n]=[round(x0+float(X)/k,1),round(y0+float(Y)/k,1)]
meta={'apache-141':dict(lens=28,**{'from':[0,12,0]}),'apache-145':dict(lens=28,**{'from':[3,5,5]}),'apache-149':dict(lens=28,**{'from':[4.5,8,-1]}),
 'apache-139':dict(lens=28,**{'from':[-9,11,-13]}),'apache-143':dict(lens=28,**{'from':[7,11,-16]}),
 'apache-207':dict(lens=45,about=True,**{'from':[14,1,-14]}),'apache-213':dict(lens=70,about=True,**{'from':[-24,1,-12]}),
 'apache-327':dict(lens=26,about=True,**{'from':[12,1.0,1]}),'apache-064':dict(lens=50,about=True,**{'from':[-12,4,14]}),
 'apache-301':dict(lens=26,about=True,**{'from':[-5,1.0,10]}),'apache-223':dict(lens=28,**{'from':[-5,0,-10]})}
meta.update({'apache-439':dict(lens=26,about=True,**{'from':[2.5,1.6,9]}),'apache-445':dict(lens=35,about=True,**{'from':[-3,.6,10]}),'apache-387':dict(lens=30,about=True,**{'from':[2.5,4.5,10.5]})})
photos={k:{**meta[k],**{q:v for q,v in d.items()}} for k,d in ph.items()}
start={'e1':[-.6,1.45,6.45],'e2':[-.2,1.45,6.45],'e3':[0,1.45,6.45],'e4':[.54,1.45,6.45],'tl':[0,1.15,6.2],'oPo':[-.3,1.15,6.25],'oPi':[-.2,1.15,6.25],'oSi':[.2,1.15,6.25],'oSo':[.3,1.15,6.25],'cabS':[.36,1.1,6.2],'cabP':[-.15,1.1,6.2],'dri':[1.,1.1,6.15],'dplS':[.27,1.05,6.15],'dplP':[-.27,1.05,6.15],'tb':[1.1,.58,5.85],'tabpin':[1.,.65,5.9],'ramtop':[.85,.95,6.],'rambot':[.85,.6,6.4],'kt':[0,.17,5.6],'sc':[.95,.43,5.75],'su':[.95,.5,5.75],'bpu':[.8,1.6,5.95],'bpl':[.75,1.35,6.25],'thS2':[1.2,1.2,6.],'tip':[0,1.55,-6.25],'light':[0,1.6,-6.05],'railF':[0,1.6,-5.7],'railA':[0,1.6,.15],'sunF':[0,1.55,-1.36],'sunA':[0,1.55,-.67],'filler':[1.1,1.5,.1],
'cowlc':[0,1.85,1.0],'Al1':[.98,1.7,.7],'E_t':[-.98,1.8,1.0],'E_b':[-.98,1.7,.7],
'cleatf':[.1,1.57,-5.6],'np_f':[.63,1.57,-3.28],'np_a':[.63,1.57,-2.13],'ribf':[.66,1.57,-4.8],'riba':[.66,1.57,.1],'chock':[.35,1.57,-5.7],
'footA':[.05,1.57,-4.55],'footB':[.1,1.57,-3.37],'footC':[.07,1.57,-2.03],'footD':[.07,1.57,-.94],'cleatm':[1.12,1.5,-.2],'sunside':[.59,1.57,-1],
'cowlo':[1.12,1.8,1.3],'cowlt':[1.05,2.05,1.35],'cowla':[1.15,1.75,2.6],'hS1':[1.05,1.62,3.9],'hS2':[1.05,1.6,4.8],'hS3':[1.02,1.57,5.7],'hP1':[-1.05,1.62,3.9],'hP2':[-1.05,1.6,4.8],'hP3':[-1.02,1.57,5.7],
'lock_f':[.06,1.65,3.65],'cleata':[1.02,1.45,6.1],'corner':[1.17,1.32,6.25],'bar_o':[.8,1.7,3.65],'bar_i':[.25,1.7,3.65],
'boxaft':[.95,1.9,5.95],'boxfu':[.98,1.95,4.0],'cap1':[1.17,1.5,3.9],'cap2':[1.17,1.5,4.9],'scS':[1.2,1.5,1.6],'scP':[-1.2,1.5,1.6],'palm':[1.15,1.6,1.1],
'arrS':[.4,1.2,-5.4],'arrP':[-.4,1.2,-5.4],'nuS':[.8,1.3,-4.6],'nuP':[-.8,1.3,-4.6],'nlS':[.75,.95,-4.6],'nlP':[-.75,.95,-4.6],
'roS':[1.18,.95,5.0],'roP':[-1.18,.95,5.0],'WS':[1.2,1.2,3.6],'HuS':[1.2,1.2,-1.0],'HlS':[1.2,.8,-1.0],'WP':[-1.2,1.2,-1.5],'HuP':[-1.2,1.2,3.4],'HlP':[-1.2,.8,3.4],
'thS':[1.2,1.35,-.3],'thP':[-1.2,1.25,6.0],'stemA':[0,.75,-5.5],
'pS_fu':[1.05,1.35,-3.4],'pS_au':[1.1,1.35,-2.4],'pS_fl':[1.0,.7,-2.9],'pS_al':[1.1,.7,-1.9],'pP_fu':[-1.0,1.35,-3.6],'pP_au':[-1.1,1.35,-2.6],'pP_fl':[-.9,.7,-3.3],'pP_al':[-1.1,.7,-2.0]}
fixed={'kt':[0,None,None],'tip':[0,1.55,-6.25],'corner':[None,1.32,6.25],'light':[0,None,None],'railF':[0,None,None],'railA':[0,None,None],'sunF':[0,None,None],'sunA':[0,None,None],'cowlc':[0,None,None],'stemA':[0,None,None]}
SHIFT=.120     # the solver frame had y = 0 below the keel; the keel at the transom is the datum
for q in start.values(): q[1]=round(q[1]-SHIFT,3)
for q in fixed.values():
    if q[1] is not None: q[1]=round(q[1]-SHIFT,3)
out='C:/Claude Scratch/BoatSim/wt/boat-warpath/tools/blender/fleet/warpath/marks.json'
rows=',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k,v in photos.items())
open(out,'w',newline='\n').write('{\n "photos": {\n'+rows+'\n },\n "fixed": '+json.dumps(fixed)+',\n "start": '+json.dumps(start)+'\n}\n')
print(sum(len(q) for p in ph.values() for q in p.values()),'marks')
