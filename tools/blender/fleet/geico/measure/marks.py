"""Marks read from ruled crops (img/*.jpg) to marks.json."""
import json
OUT="C:/Claude Scratch/BoatSim/wt/boat-geico/tools/blender/fleet/geico/marks.json"
def c(x0,y0,k): return lambda px,py:[round(x0+px/k,1),round(y0+py/k,1)]
a40,b40,c40=c(0,290,4.524),c(400,290,4.524),c(690,290,5.0)
a41,b41=c(0,150,3.654),c(480,0,2.266)
a10,b10,c10=c(0,700,.8636),c(2100,700,.8636),c(4100,700,.8444)
a12,b12=c(0,150,2.969),c(560,150,2.969)
a03,b03=c(120,110,5.278),c(420,130,6.333)
a02,b02=c(0,200,3.8),c(440,180,3.8)
g43=c(40,140,2.014); g11=c(40,170,2.191); g15=c(0,100,1.484); g33=c(40,200,1.979)
g31=c(0,0,1.855); a30,b30=c(0,480,1.726),c(1000,480,1.813)
P={
'g40':dict(lens=30,about=True,**{'from':[-1,11,1]},
 starboard=dict(tip=a40(280,408),mouth=a40(608,428),e_hinge_o=c40(76,200),e_hinge_i=c40(78,368),slot_o=c40(341,232),slot_i=c40(347,347),e_latch_o=c40(676,186),e_latch_i=c40(700,465),
   pipes=c40(818,290),red=c40(895,181),eye_a=c40(930,557),fin=c40(1140,463),s_hinge_o=c40(1098,285),s_hinge_i=c40(1108,368),s_latch=c40(1235,374),tr_o=c40(1258,293),tr_i=c40(1310,650),tail=c40(1512,685),c_hinge=b40(700,498),badge=b40(1228,436)),
 port=dict(tip=a40(138,853),mouth=a40(505,830),e_hinge_i=c40(86,1005),e_hinge_o=c40(88,1210),slot_i=c40(372,1045),slot_o=c40(374,1186),e_latch_i=c40(735,938),e_latch_o=c40(755,1275),
   pipes=c40(904,1165),red=c40(1005,1311),eye_a=c40(962,870),fin=c40(1195,903),s_hinge_i=c40(1195,1120),s_hinge_o=c40(1205,1217),s_latch=c40(1335,1135),tr_o=c40(1382,1215),tr_i=c40(1340,830),tail=c40(1527,793),c_hinge=b40(692,600),badge=b40(1224,706)),
 free=dict(dome=b40(1100,552),blk=b40(1190,558),enddot=b40(1430,580))),
'g41':dict(lens=28,about=True,**{'from':[-3,9,9]},
 starboard=dict(tip=a41(180,738),e_hinge_o=a41(1800,103),e_hinge_i=a41(1728,324),slot_o=b41(197,387),slot_i=b41(174,488),e_latch_o=b41(475,288),e_latch_i=b41(424,553),pipes=b41(585,360),red=b41(694,237),eye_a=b41(630,610),
   fin=b41(790,468),s_hinge_o=b41(896,298),s_hinge_i=b41(886,386),s_latch=b41(1048,369),tr_o=b41(1103,273),tr_i=b41(1085,678),c_hinge=a41(922,645),badge=a41(1403,494)),
 port=dict(tip=a41(28,1150),e_hinge_i=a41(1508,1185),e_latch_i=b41(337,1019),e_latch_o=b41(280,1370),pipes=b41(450,1265),red=b41(522,1437),eye_a=b41(585,942),fin=b41(725,985),s_hinge_i=b41(796,1235),s_hinge_o=b41(783,1352),s_latch=b41(980,1266),
   tr_o=b41(1020,1375),tr_i=b41(1075,870),c_hinge=a41(880,775),badge=a41(1294,884)),
 free=dict(dome=a41(1200,672),blk=a41(1290,673),enddot=a41(1571,679))),
'g10':dict(lens=600,about=True,**{'from':[-60,3,-18]},
 starboard=dict(tip=a10(197,452),eye_w=a10(715,553),fin=c10(373,377)),
 port=dict(tip=a10(707,457),step1=b10(1294,815),step2=c10(202,791),fin=c10(708,380)),
 free=dict(tee2=b10(1498,176),pe_tl=b10(1122,458),pe_bl=b10(1108,738),pi_tr=b10(1425,456),pi_br=b10(1415,736))),
'g12':dict(lens=500,about=True,**{'from':[45,-6,-12]},
 starboard=dict(tip=b12(1605,662),step1=a12(1413,798),step2=a12(880,797),chine_a=a12(288,815),hub=a12(85,918)),
 port=dict(tip=b12(1897,860),eye_w=b12(1517,913),keel_a=a12(705,1155)),
 free=dict(rud_b=a12(150,1135),se_bl=a12(1290,722),si_br=a12(1525,722),se_tl=a12(1335,552))),
'g11':dict(lens=500,about=True,**{'from':[50,3,-14]},
 starboard=dict(tip=g11(1857,73),step1=g11(808,292),step2=g11(505,311),chine_a=g11(163,342)),
 port=dict(eye_w=g11(1883,130)),
 free=dict(se_tl=g11(720,130),se_bl=g11(725,248),si_br=g11(850,243),si_tr=g11(850,120))),
'g15':dict(lens=400,about=True,**{'from':[40,8,-25]},
 starboard=dict(tip=g15(1756,680),fin=g15(145,540)),
 port=dict(eye_w=g15(1886,711),fin=g15(382,535)),
 free=dict(tee2=g15(655,432),se_tl=g15(562,618),se_bl=g15(562,775),si_tr=g15(700,625),si_br=g15(700,780))),
'g02':dict(lens=400,about=True,**{'from':[-45,-3,-18]},
 starboard=dict(tip=a02(38,135),eye_w=a02(415,250),keel_a=b02(828,950),hub=b02(1040,1010)),
 port=dict(tip=a02(645,55),step1=b02(678,617),step2=b02(1133,678),chine_a=b02(1642,770),keel_a=b02(1400,883),hub=b02(1715,893)),
 free=dict(rud_b=b02(1445,1070),pe_tl=b02(548,275),pe_bl=b02(552,518),pi_tr=b02(748,295),pi_br=b02(757,542))),
'g03':dict(lens=35,about=True,**{'from':[-12,-3,-14]},
 starboard=dict(tip=a03(103,270),eye_w=a03(657,455),keel_a=b03(1085,1028)),
 port=dict(tip=a03(497,130),step1=b03(1113,836),step2=b03(1425,893),chine_a=b03(1675,953)),
 free=dict(pe_tl=b03(1015,505),pe_bl=b03(1010,740),pi_tr=b03(1195,553),pi_br=b03(1180,773))),
'g43':dict(lens=100,about=True,**{'from':[-4,30,-24]},
 starboard=dict(tip=g43(885,1293),mouth=g43(818,1046),slot_o=g43(353,141),slot_i=g43(400,134),c_hinge=g43(590,218),pipes=g43(340,80)),
 port=dict(tip=g43(1245,1223),mouth=g43(1100,995),slot_i=g43(657,108),slot_o=g43(702,107),c_hinge=g43(637,214),pipes=g43(645,50))),
'g31':dict(lens=30,about=True,**{'from':[-2.5,-.6,9.2]},
 port=dict(tb_i=g31(1080,425),cut=g31(740,328),hub=g31(722,553),ring=g31(150,760),keel_a=g31(118,945)),
 starboard=dict(tb_i=g31(1330,520),cut=g31(1528,603),hub=g31(1840,860),ring=g31(1250,950),keel_a=g31(1040,1055)),
 free=dict(rud_b=g31(1750,1010))),
'g33':dict(lens=300,about=True,**{'from':[-22,2,55]},
 port=dict(fin=g33(1292,250),pipes=g33(1085,300),b_ob=g33(1115,515),cut=g33(1307,473),keel_a=g33(1165,605)),
 starboard=dict(fin=g33(1590,248),pipes=g33(1665,305),b_ob=g33(1795,515),cut=g33(1680,475),keel_a=g33(1600,608)),
 free=dict(rud_b=g33(1555,665),pe_tl=g33(418,283),pe_bl=g33(420,440),pi_tr=g33(510,283),pi_br=g33(512,440))),
'g30':dict(lens=28,about=True,**{'from':[4.5,1.5,11]},
 starboard=dict(step1=b30(1200,745),step2=b30(820,825),ring=a30(1085,1135),chine_a=a30(1664,1055),keel_a=a30(1195,1175),fin=a30(665,130),pipes=a30(1430,312)),
 free=dict(tee2=a30(1735,40))),
}
start=dict(tb_i=[.22,.55,6.7],cut=[.66,.55,6.7],hub=[1.2,-.1,7.2],ring=[1.2,.2,6.0],b_ob=[1.2,.45,6.6],rud_b=[0,-.35,7.4],tip=[1.05,1.0,-6.705],mouth=[.78,1.27,-5.5],eye_w=[.85,.95,-5.6],step1=[1.75,.42,1.2],step2=[1.75,.42,3.5],chine_a=[1.72,.40,5.8],keel_a=[.95,0,5.8],
 e_hinge_o=[1.45,1.45,3.0],e_hinge_i=[.95,1.5,3.0],slot_o=[1.35,1.45,3.8],slot_i=[1.0,1.45,3.8],e_latch_o=[1.5,1.4,4.8],e_latch_i=[.7,1.4,4.8],pipes=[1.2,1.45,5.2],red=[1.55,1.3,5.6],eye_a=[.45,1.35,5.5],
 fin=[.7,1.75,6.2],s_hinge_o=[1.25,1.2,6.1],s_hinge_i=[1.0,1.2,6.1],s_latch=[1.1,1.15,6.5],tr_o=[1.4,1.1,6.6],tr_i=[.35,1.1,6.705],tail=[.18,1.1,7.3],c_hinge=[.17,2.1,.9],badge=[.45,1.95,2.5],
 dome=[0,2.05,2.1],blk=[0,2.0,2.4],enddot=[0,1.85,3.1],tee2=[0,2.15,2.2],
 pe_tl=[-1.8,1.3,.6],pe_bl=[-1.8,.6,.6],pi_tr=[-1.8,1.3,1.7],pi_br=[-1.8,.6,1.7],se_tl=[1.8,1.3,2.3],se_bl=[1.8,.6,2.3],si_tr=[1.8,1.3,1.2],si_br=[1.8,.6,1.2])
fixed=dict(tip=[None,1.0,-6.705],tr_i=[None,None,6.705],keel_a=[None,0,None],dome=[0,None,None],blk=[0,None,None],tee2=[0,None,None],rud_b=[0,None,None])
def dump(P):
    ph=',\n'.join('  '+json.dumps(k)+': '+json.dumps(v) for k,v in P.items())
    open(OUT,'w',newline='\n').write('{\n "photos": {\n'+ph+'\n },\n "fixed": '+json.dumps(fixed)+',\n "start": '+json.dumps(start)+'\n}\n')
if __name__=='__main__': dump(P)
