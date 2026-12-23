from lines import *
np.set_printoptions(suppress=True,precision=3)
c=lambda x,y:(1240+x/2.5,800+y/2.5); r=lambda x,y:(x/.8261,250+y/.8261); u=lambda x,y:(x/1.6337,520+y/1.6337)
print('128 transom edge', on_plane('riva-128',[c(1760,575),(c(1740,632)),c(1717,703)],0,-.90))
print('2898 transom edge',on_plane('DSC_2898',[r(238,750),r(250,810),r(262,860),r(272,918)],0,.90))
w=lambda x,y:(x/1.6493,850+y/1.6493); z=lambda x,y:(x/1.6493,780+y/1.6493); v=lambda x,y:(40+x/1.7086,900+y/1.7086)
print('084',on_plane('riva-084',[w(1752,290),w(1737,330),w(1720,367)],0,-.90))
print('078',on_plane('riva-078',[v(1806,365),v(1798,400),v(1790,432)],0,-.90))
print('074',on_plane('riva-074',[z(1788,347),z(1783,375),z(1778,402)],0,-.90))
# transom outline 188 on its own plane
f=lambda Q:Q[:,2]-S.transom(Q[:,0],Q[:,1])
print('188 outline', on('riva-188',[u(82,1650),u(88,1320),u(1787,1660),u(1785,1322),u(963,1773),u(963,1322)],f,4,9))
