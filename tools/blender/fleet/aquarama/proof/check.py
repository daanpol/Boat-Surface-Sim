from lines import *
import time
t=time.time()
np.set_printoptions(suppress=True,precision=3,linewidth=170)
r=S._r; print('rail x err mm',((S.rail(r[0])[:,0]-r[1])*1000).round(0)); print('rail y err',((S.rail(r[0])[:,1]-r[2])*1000).round(0))
c=S._c; print('chine x err',((S.chine(c[0])[:,0]-c[1])*1000).round(0)); print('chine y err',((S.chine(c[0])[:,1]-c[2])*1000).round(0))
k=S._k; print('keel err',((S.keel(k[0])-k[1])*1000).round(0))
w=S._w; print('stripe err',((S.stripes(w[0])-w[1:].T)*1000).round(0).tolist())
p=S._deck_points(); print('deck err'); 
for q in p[:25]: print('  ',q[:3],round((S.deck(q[0],q[1])-q[2])*1000))
print('edge err',((S.deck(p[25:,0],p[25:,1])-p[25:,2])*1000).round(0))
print('side pts (y,z)->x'); 
for n,(x,y,z) in dict(bowlight=(.765,1.391,-3.348),scoop_a=(1.04,.974,1.413),scoop_b=(.98,.922,2.036),rod=(.922,.877,2.736),button=(.893,.846,3.039),louvre=(.995,.4376,2.698),rail2=(1.085,.6635,1.0605),
  hip1=(.75,.925,3.78),hip2=(.793,.769,3.92),hip3=(.831,.608,4.055),foot1=(.935,.534,3.37),foot2=(.951,.557,2.934),foot3=(.911,.517,3.699),wl1=(.972,.469,-1.473),wl2=(1.099,.416,-.243),wl3=(1.061,.342,1.436),wl4=(.983,.292,2.708),s1=(1.028,.727,-1.481),s2=(.847,.771,-2.286)).items():
    print('  ',n,x,round(float(S.side_x(y,z)),3), round((float(S.side_x(y,z))-x)*1000))
print('corner',S.corner(np.array([3.5,3.6,3.7,3.8,3.9,4.0,4.1,4.2])))
print('hip photo: (.71,1.0,3.65)(.75,.925,3.78)(.774,.852,3.86)(.793,.769,3.92)(.812,.687,3.985)(.831,.608,4.055)(.846,.55,4.11)')
print('time',time.time()-t)
