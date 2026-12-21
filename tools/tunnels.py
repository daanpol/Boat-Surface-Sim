"""Hand-lofted sponsons for three distinct tunnels, drawn in running trim."""
def sponsons(table,base,belly,deck,join,aperture,band):
    # z, tunnel side, outside, pad, turn of bilge, rub rail, crown, tunnel roof
    # Stop before the U-11 pad break. The bridge and pad share the same bow.
    stop={'cat':(-1.35,.35),'f1':(-.32,1.64),'unlimited':(-2.866,-1.60)}
    dims=loft_line(table,stop[key],stations)
    ts=sorted(set(sample(table,5)+[join]+[d[0] for d in aperture]))
    def pod(z,u,s,extra=.0):
        a,b,k,h,y,d,r=dims(z)
        return (s*mix(a,b,u),mix(d,y,u**3)+.025*sin(u*pi)+extra,z)
    def shoulder(z,v,s,off=0):
        a,b,k,h,y,d,r=dims(z)
        return (s*(b-(b-a)*.084*(1-v)**2+off),mix(h,y,v),z)
    def section(z,s):
        a,b,k,h,y,d,r=dims(z)
        return [(s*a,d,z),(s*a,r,z),(s*mix(a,b,.055),k+.044,z),
                (s*mix(a,b,.087),k,z),(s*mix(a,b,.329),k,z),
                (s*mix(a,b,.765),mix(k,h,.68),z),shoulder(z,0,s),shoulder(z,1,s)]
    check=[z for z in ts if key!='unlimited' or z<=-1.497]
    bow_checks[key]=bow_sections(dict(sheer=[shoulder(z,1,1) for z in check],
                                      bottom=[section(z,1)[3] for z in check]),plan['length'])
    for s in (-1,1):
        p=[section(z,s) for z in ts]
        surface(belly,[r[1:7] for r in p],False,s<0)
        surface(base,[r[:2] for r in p if r[0][2]<=join],False,s<0)
        strip(deck,ts,lambda z,u:pod(z,1-u,s),s,11)
        for u,v,m in band:
            strip(m,ts,lambda z,f:shoulder(z,mix(u,v,f),s),s,4)
        for z in (ts[0],ts[-1]):
            shellcap(base,section(z,s)+[pod(z,u,s) for u in span(.9,.1,8)],(z==ts[0])==(s>0))
        for z in [join,ts[-1]]:
            a,b,k,h,y,d,r=dims(z)
            panel(base,[(0,r,z),(s*a,r,z),(s*a,d,z),(0,d,z)],(z==join)==(s>0))
        zs=[z for z in ts if z>=join]
        strip(belly,zs,lambda z,u:(s*dims(z)[0]*u,dims(z)[6]-.043*sin(u*pi),z),s,6)
        def inside(z):return stations(aperture,z)[0] if aperture[0][0]<=z<=aperture[-1][0] else 0
        for a,b in [(join,aperture[0][0]),(aperture[0][0],aperture[-1][0]),(aperture[-1][0],ts[-1])]:
            zs=[z for z in ts if a<=z<=b]
            if len(zs)<2:continue
            def spanpoint(z,u):
                x=mix(dims(z)[0],inside(z) if a==aperture[0][0] else 0,u)
                return (s*x,dims(z)[5]+.035*(1-(x/dims(z)[0])**2),z)
            strip(deck,zs,spanpoint,s,7)
            if a==aperture[0][0]:
                strip('carbon',zs,lambda z,u:(s*inside(z),mix(spanpoint(z,1)[1],dims(z)[6],u),z),s,1)
    return dims,pod,shoulder

def mti():
    # 340X. Photo 30, 1032px wide. Tips x42, bridge x114, screen x420,
    # transom x853. The centre pad projects to x889 between the two engines.
    suit(base='bbc6cf',belly='090e16',top=('paint','d9e2e8',.211,.327),navy='172536',
         cream=('leather','eeeee9',.48,.02),welt='d62e26',edge='495a71',glass=('glass','314866',.156,.24))
    table=[(-5.1816,.854,.885,1.005,1.028,1.069,1.078,1.036),
      (-5.008,.828,1.064,.834,.94,1.112,1.136,1.001),(-4.734,.761,1.213,.629,.812,1.141,1.166,.958),
      (-4.117,.666,1.337,.388,.659,1.179,1.209,.889),(-3.264,.63,1.425,.161,.458,1.239,1.266,.806),
      (-2.202,.699,1.481,.05,.334,1.28,1.304,.739),(-1.293,.858,1.509,.017,.293,1.292,1.322,.665),
      (-.446,1.242,1.524,.009,.256,1.279,1.317,.568),(.35,1.349,1.524,.0,.239,1.248,1.29,.552),
      (1.36,1.366,1.514,.0,.216,1.201,1.245,.533),(2.87,1.267,1.498,0,.219,1.132,1.175,.482),
      (3.667,.794,1.487,0,.208,1.045,1.096,.456),(4.432,.653,1.479,0,.195,.938,.988,.433),
      (5.1816,.651,1.462,0,.164,.868,.907,.401)]
    aperture=[(-.159,.374),(.121,.815),(.649,1.112),(1.322,1.23),(2.097,1.187),(2.837,.943)]
    dims,pod,outer=sponsons(table,'base','belly','top',-4.117,aperture,
        [(0,.18,'belly'),(.18,.234,'white'),(.234,.309,'navy'),(.309,.642,'base'),(.642,.683,'edge'),(.683,.762,'white'),(.762,.845,'navy'),(.845,1,'top')])
    def top(z,s,x,dy=.006):
        a,b,k,h,y,d,r=dims(z)
        if x<a:return (s*x,d+.035*(1-(x/a)**2)+dy,z)
        return pod(z,(x-a)/(b-a),s,dy)
    bow_lights(top(-2.968,1,1.328,0))
    for s in (-1,1):
        # The curved bridge projects between the fork tips.
        for h in (1.245,.884):
            strip('top' if h>1 else 'belly',seq(18),
                  lambda u,t:(s*.666*u,mix(h,1.226 if h>1 else .882,u)-.014,
                              -4.117-.151*(1-u)*t),s if h>1 else -s,4)
        strip('base',seq(18),lambda u,t:(s*.666*u,.871+.36*t,-4.268+.151*u),s)
        # Foredeck striping and recessed locker hatches.
        def band(z,t):
            a,b=dims(z)[:2]
            # Continue each stripe over the bridge with a tangent join.
            q=max(0.,min(1.,(z+2.6)/2.3))
            start=mix(a,b*.67,q*q*(3-2*q))
            return top(z,s,mix(start,b,t),.008)
        for color,lo,hi in [('navy',.22,.291),('white',.291,.419),('edge',.419,.48),('navy',.772,.814)]:
            strip(color,sample(table,6),lambda z,u:band(z,mix(lo,hi,u)),s,2)
        rail('navy',[outer(z,.958,s,.008) for z in sample(table)],.014,6)
        lettering('edge','MTI',lambda u,v:outer(2.897-2.484*s*(u-.5),.347+.262*v,s,.007),'arialbi')
        for z,w in [(-1.38,.461),(3.819,.369)]:
            loop=[top(z+math.copysign(abs(cos(a))**.3,cos(a))*.491,s,1.056+w*.5*math.copysign(abs(sin(a))**.3,sin(a)),.009) for a in span(0,tau,40)]
            rail('edge',loop,.006,5)
            for x in [.952,1.16]:stud('inox',top(z-.324,s,x,.01),.025,.01)
        for z in [-3.187,-2.253,3.54,4.647]:stud('inox',top(z,s,dims(z)[1]-.08),.028,.012)
        for k in range(3):
            strip('navy',span(1.12,4.87,36),lambda z,t:outer(z,.309+.045*k+.018*t+.348*(z-1.12)/3.75,s,.006),s)
        # Rounded low wind ring, swept back down both coamings.
        def visor(u,v):
            a=u*1.584
            return (s*(1.298-.056*v)*sin(a),1.342-.092*u*u+v*(.358-.09*u*u),
                    1.542-(1.899-.314*v)*cos(a))
        for low,high,c in [(0,.395,'navy'),(.395,1,'glass')]:
            strip(c,seq(44),lambda u,t:visor(u,mix(low,high,t)),-s,4)
            rail('edge',[visor(u,high) for u in seq(44)],.012)
        tail=(s*1.273,1.222,2.526)
        panel('glass',[visor(1,0),visor(1,1),tail])
        rail('navy',[visor(1,1),tail,visor(1,0)],.017)
        rail('inox',[visor(.702,u) for u in seq(4)],.009)
        # The projecting boarding step lies between the two motor brackets.
        for y,material in [(.94,'carbon'),(.75,'belly')]:
            strip(material,span(5.17,5.595,12),lambda z,t:(s*t*(.493-.296*((z-5.17)/.425)**1.47),y,z),
                  -s if y>.8 else s,6)
        strip('navy',span(5.17,5.595,12),lambda z,t:(s*(.493-.296*((z-5.17)/.425)**1.47),.75+t*.19,z),s)
        panel('navy',[(0,.75,5.595),(s*.197,.75,5.595),(s*.197,.94,5.595),(0,.94,5.595)],s<0)
        rail('thread',[(s*.469,.948,5.17),(s*.174,.948,5.569),(0,.948,5.569)],.007,6)
        # Split nonskid pad trims taper to the transom.
        def pad(z,u):
            w=mix(.922,.476,(z-2.874)/2.295)
            return top(z,s,mix(.014,w,u),.024)
        strip('carbon',span(2.874,5.169,26),lambda z,u:pad(z,1-u),s,8)
        for u in [.015,.938,1]:rail('thread',[pad(z,u) for z in span(2.874,5.169,26)],.008,6)
        for z in [2.876,3.715,4.503,5.162]:rail('thread',[pad(z,u) for u in seq(10)],.008,6)
        box('hide',(s*1.147,.994,1.36),(.151,.531,1.969),.058)
        box('cream',(s*1.09,1.093,1.452),(.096,.128,1.851),.043)
        # The two outside seats sit half a row behind the pilots.
        bucket(s*.418,.993,1.135,.583,.727)
        bucket(s*.879,.969,1.568,.477,.591)
    lettering('edge','MTI',lambda u,v:top(-2.486-.94*(u-.5),1,.225*(v-.5),.008),'arialbi')
    box('carbon',(0,.697,1.449),(2.284,.103,2.787),.033)
    box('navy',(0,.968,2.832),(2.065,.468,.096),.032)
    for x in [-.842,-.284,.284,.842]:bucket(x,.929,2.431,.529,.622)
    box('navy',(0,.84,1.188),(.201,.262,1.311),.047)
    box('hide',(0,.992,1.266),(.235,.092,.535),.036)

def racer(z0,z1,t,w,rise,base,color):
    # Low ellipsoidal, continuous glazing above an opaque cockpit sill.
    def p(u,v,dh=0):
        a=pi*(u-.5)
        return ((w+dh)*sin(a)*(1-.187*max(0,-v)),base+(rise+dh)*cos(a)*math.sqrt(max(0,1-v*v))*(1-(.233 if key=='f1' else .351)*v*v if v<0 else 1),
                t+v*((t-z0) if v<0 else (z1-t))+.242*abs(sin(a))**2*(1-v*v))
    for a,b,m in [(-1,-.99,color),(-.99,.321,'glass'),(.321,1,color)]:
        strip(m,span(a,b,18),lambda z,u:p(1-u,z),1,28)
    for v in [-.99,.321]:rail(color,[p(u,v,.008) for u in seq(29)],.02)
    for u in [.198,.802]:
        rail('black',[p(u,v,.004) for v in span(-.99,.321,21)],.011)
        rail(color,[p(u,v,.013) for v in span(-.99,.321,21)],.009)
    for u in [0,1]:
        rail(color,[p(u,v) for v in span(-1,1,29)],.019)
    for s in [-1,1]:
        rod('black',(s*w,base+.126,t-.13),(s*(w+.231),base+.146,t-.062),.014)
        box(color,(s*(w+.238),base+.146,t-.062),(.134,.075,.142),.029)
        box('inox',(s*(w+.238),base+.146,t+.011),(.112,.059,.009),.004)
    for s in (-1,1):
        box(color,(s*(w-.047),base-.145,t+.096),(.118,.322,(z1-z0)*.854),.051)
    panel(color,[p(u,-1) for u in seq(14)]+[(w,base-.157,z0+.221),(-w,base-.157,z0+.221)])
    bucket(0,base-.467,t+.113,.483,.631,'hide','carbon',True)

def unlimited():
    # URG's 2025 top and bottom views. The tuck behind the two running pads
    # and taper of the air trap are independent of the front wing.
    suit(base='fcdf0e',belly='c4c6bf',top='ffe414',blue='0055af',navy='062854',
         yellow='ffeb17',black='0a1219',glass=('glass','354859',.102,.314))
    table=[(-4.6,1.255,1.349,.532,.565,.716,.742,.666),
       (-4.541,1.246,1.609,.497,.569,.728,.788,.669),(-4.238,1.22,1.942,.404,.521,.78,.848,.681),
       (-3.537,1.215,2.139,.246,.43,.814,.894,.694),(-2.866,1.203,2.175,.125,.342,.836,.918,.576),
       (-1.497,1.183,2.149,.14,.235,.822,.91,.489),(-1.355,1.166,2.109,.159,.207,.807,.871,.433),
       (-1.209,1.164,2.05,.19,.207,.8,.849,.398),(-1.083,1.166,1.836,.292,.452,.781,.825,.366),
       (-.153,1.146,1.66,.301,.453,.74,.773,.332),(.423,1.123,1.581,.276,.425,.706,.734,.271),
       (2.788,1.033,1.414,.235,.359,.589,.619,.273),(4.129,.934,1.203,.212,.316,.48,.536,.256),
       (4.203,.899,1.151,.201,.291,.432,.486,.239)]
    dims,pod,outer=sponsons(table,'base','belly','top',-2.866,[(-2.863,.361),(-1.3,.376)],
                                 [(0,.312,'belly'),(.312,1,'base')])
    # Leading edge spar. The forward canard in KEEL remains articulated.
    rod('base',(-1.239,.733,-3.168),(1.239,.733,-3.168),.055,24)
    for s in (-1,1):
        rail('blue',[pod(z,.083,s,.015) for z in span(-4.534,-.762,40)],.043)
        strip('blue',span(-4.354,-.693,42),lambda z,v:pod(z,mix(.07,.184,v),s,.012),s,4)
        strip('blue',span(-4.056,-1.02,36),lambda z,u:pod(z,.587+(.157+.082*sin((z+4.05)*1.03))*(2*u-1),s,.013),s,9)
        lettering('white','FLAV-R-PAC',lambda u,v:pod(-2.56-s*2.514*(u-.5),.586+.169*(v-.5),s,.027),'timesbd')
        lettering('navy','FARMER OWNED',lambda u,v:outer(-2.309-1.653*s*(u-.5),.532+.175*v,s,.007),'arialbd')
        for z in [-2.939,-2.671]:
            rod('blue',(s*1.194,.84,z),(s*1.194,.973,z),.009)
        # Wing fences with a swept leading edge, control stays and two livery bands.
        def fin(t,u):
            return (s*1.148,.613+t*1.439,2.96+1.303*t+u*(1.276-.672*t))
        for lo,hi,c in [(0,.206,'blue'),(.206,.248,'white'),(.248,.787,'top'),(.787,.858,'navy'),(.858,1,'blue')]:
            strip(c,span(lo,hi,4),fin,-s)
        for u in [0,1]:rail('blue',[fin(t,u) for t in seq(14)],.021)
        trimline('carbon',fin(.924,.408),(s*.342,.736,3.851),.015)
        lettering('blue','11',lambda u,v:(s*1.161,.998+.576*v,4.01+.361*v-.435*s*(u-.5)),'ariblk')
        # Flush access doors down the spine of the hull.
        for j in range(5):
            z=.085+j*.55
            outline=[pod(z+.25*c,.469+.36*v,s,.014) for c,v in [(-1,-1),(1,-1),(1,1),(-1,1),(-1,-1)]]
            rail('edge',outline,.006,5)
            for c in (-1,1):stud('brushed',pod(z+.212*c,.544,s,.011),.019,.005)
    strip('base',span(-1.165,1.165,13),lambda x,t:(x,2.051+.035*sin(t*pi),4.195+.63*t),1,9)
    rail('blue',[(-1.164,2.051,4.195),(1.164,2.051,4.195)],.024)
    lettering('navy','FLAV-R-PAC',lambda u,v:(1.88*(u-.5),2.098,4.533-.247*v),'timesbd')
    # Reinforced transom bracket reaches the surface drive beyond the air trap.
    box('blue',(0,.33,4.355),(.393,.221,.371),.055)
    rod('carbon',(0,.294,4.281),(0,.164,4.641),.093,24)
    # Centre pod clears both spars and the opening under the cockpit.
    fair('blue',[(-3.576,.021,.848,.896),(-3.278,.257,.633,1.035),
                 (-2.805,.459,.494,1.166),(-2.228,.511,.504,1.179),(-1.218,.545,.752,1.175),
                 (.622,.582,.583,1.049),(2.104,.346,.626,.898)],4,28,(-2.741,-1.557,.651))
    racer(-2.919,-1.098,-1.852,.442,.367,1.084,'blue')
    fair('blue',[(-1.508,.33,.829,1.208),(-.862,.461,.688,1.498),
                 (-.416,.485,.63,1.486),(.206,.457,.648,1.31)],4,24)
    # High air scoop with a dark return under the rim, then the turbine fairing and tailpipe.
    def duct(z,u):
        w,b,t=stations(inlet,z)
        return (w*math.copysign(abs(cos(u))**.739,cos(u)),
                mix(b,t,.5+.5*math.copysign(abs(sin(u))**.771,sin(u))),z)
    inlet=[(-.973,.517,1.44,1.835),(-.809,.537,1.548,1.939),(-.312,.571,1.137,1.951),
           (.194,.577,.768,1.906),(1.102,.535,.72,1.661),(1.603,.469,.673,1.494),
           (1.938,.412,.608,1.38),(2.124,.34,.612,1.088)]
    surface('blue',[[duct(z,a) for a in span(0,tau,40)] for z in sample(inlet,6)])
    panel('black',[duct(-.971,a) for a in span(0,tau,40)[:-1]],True)
    rail('blue',[duct(-.973,a) for a in span(0,tau,41)],.017)
    for s in (-1,1):
        lettering('white','FLAV-R-PAC',lambda u,v:tuple(Vector(duct(.366-.99*s*(u-.5),mix(.166,.54,v) if s>0 else pi-mix(.166,.54,v)))+Vector((s*.009,0,0))),'timesbd')
    rod('brushed',(0,.983,1.953),(0,.996,2.64),.253,36)
    disc('shadow',0,.996,2.648,.232,.032,38)
    ring('brushed',0,.996,2.658,.246,.019,38,7)
    stud('shadow',(0,1.992,-.602),.048,.074)

def dac():
    # 2024 Team Vietnam, DAC number 1. Narrow pontoon toes, flat outboard tunnel,
    # slotted visor and long central spine merging into the engine cowl.
    suit(base='da0816',top='f20e20',navy='151b38',belly='c1bfbe',black='110e13',
         yellow='fff21b',glass=('glass','1c2332',.073,.272))
    data=[(-2.6,.851,.882,.311,.333,.369,.376,.313),(-2.49,.768,.967,.284,.322,.397,.418,.346),
        (-2.2,.644,1.047,.226,.292,.449,.482,.389),(-1.774,.555,1.082,.136,.252,.529,.573,.394),
        (-1.045,.529,1.1,.048,.193,.539,.586,.36),(.142,.526,1.1,0,.131,.49,.536,.292),
        (1.642,.576,1.08,.04,.123,.421,.454,.256),(2.6,.607,1.039,.061,.148,.371,.416,.24)]
    dims,pod,outer=sponsons(data,'base','belly','top',-1.774,[(-1.208,.286),(.039,.296)],
        [(0,.441,'belly'),(.441,.505,'black'),(.505,.698,'white'),(.698,1,'base')])
    # The bodywork is a folded shell with the opening left clear for the driver.
    table=[(-2.517,.024,.421,.438),(-2.252,.184,.411,.584),(-1.768,.346,.442,.843),
         (-1.185,.414,.482,1.027),(-.891,.423,.389,.94),(-.195,.438,.392,.927),
         (.232,.436,.342,.899),(1.753,.407,.311,.819),(2.495,.371,.244,.78)]
    spine=loft_line(table,(-1.75,-1.185),stations)
    fair('base',[(*p,.85) for p in table],6,28,(-1.126,-.241,.45),profile=spine)
    # Coaming under the entire windscreen. The cockpit cutout begins
    # aft of the toe of the screen and stays below the driver's sightline.
    fair('base',[(-1.694,.241,.598,.831),(-1.392,.352,.652,.927),
                 (-1.24,.354,.663,.995),(-1.084,.358,.614,.984)],5,20)
    for s in (-1,1):
        strip('base',span(-1.255,-.188,20),lambda z,t:(s*(.332+.045*t),.567+.404*t,z),s,4)
        rail('base',[(s*.365,.97,z) for z in span(-1.246,-.21,17)],.021,8)
    racer(-1.247,.105,-.455,.372,.433,.971,'base')
    for s in [-1,1]:
        def side(z,t):
            w,lo,hi=spine(z)
            h=stations([(-2.41,.505),(-1.164,.851),(-.295,.991),(.142,1.33),(2.48,1.121)],z)[0]
            # Keep the forward panel inside the lofted pod until the
            # bridge takes over. Its former square edge stood above the tip.
            a=max(0.,min(1.,(z+2.18)/.5))
            f=a*a*(3-2*a)
            x=mix(.82*w,w,f)*(1-.181*t)
            bottom=mix(mix(lo,hi,.34),dims(z)[5]-.012,f)
            top=mix(mix(lo,hi,.64),h,f)
            return (s*x,mix(bottom,top,t),z)
        strip('base',sample(table,6)[1:],side,s,8)
        for j in range(6):
            z=.435+j*.047
            rail('black',[side(z,t) for t in span(.208,.575,6)],.006,5)
        def sign(u,v):
            x,y,z=side(.061-.419*s*(u-.5),.523+.452*v)
            return (x+s*.018,y,z)
        strip('yellow',seq(7),sign,s,4)
        lettering('black','1',lambda u,v:tuple(Vector(sign(.286+.443*u,.112+.776*v))+Vector((.008*s,0,0))),'ariblk')
        def flank(u,v):
            return tuple(Vector(side(1.411-1.266*s*(u-.5),.238+.511*v))+Vector((.018*s,0,0)))
        strip('navy',seq(14),flank,s,3)
        lettering('white','VIETNAM',lambda u,v:tuple(Vector(flank(.035+.936*u,.216+.554*v))+Vector((s*.009,0,0))),'ariblk')
        lettering('white','FLEUR DE LYS',lambda u,v:tuple(Vector(side(-.555-1.026*s*(u-.5),.101+.225*v))+Vector((s*.013,0,0))),'timesbd')
        star=[]
        for i in range(10):
            a=pi*.5+i*pi*.2;r=.171 if i%2==0 else .07
            star.append(tuple(Vector(side(2.184+r*cos(a),.426+.271*sin(a)*r/.171))+Vector((s*.012,0,0))))
        panel('yellow',star)
        rail('white',[pod(z,.746,s,.009) for z in span(-1.94,2.456,26)],.008)
    fair('base',[(-.398,.286,.898,1.36,.84),(-.07,.359,.754,1.349,.82),(.304,.372,.613,1.304,.55),
                 (1.759,.321,.511,1.166,.52),(2.487,.306,.351,1.163,.54)])
    rod('black',(0,1.272,.456),(0,1.671,.562),.005)
