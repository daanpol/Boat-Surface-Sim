"""Monohulls. Half sections are traced from chine up around the sheer."""
def monocoque(table,finish,stripe,deckpaint,openings,turn=0,rake=0):
    # Axial station, deck width/2, bottom, chine, sheer, camber
    ends={'aquarama':(.6,2.1),'sport':(.23,1.96),'aster':(.7,3.8),'offshore':(1.46,4.8)}
    # Axial setback of the keel at successive bow stations. Interpolate
    # it in the same basis as the other offsets, then share it through
    # the depth of the section. The topside and bottom meet on one stem.
    setbacks={'aquarama':(.051,.108,.230,.274,.116,.012),
              'aster':(.085,.169,.261,.275,.205,.048),
              'sport':(.069,.098,.172,.181,.129,.034),
              'offshore':(.126,.244,.268,.167,.09,.013)}[key]
    controls=[(*row,setbacks[i] if i<len(setbacks) else 0.) for i,row in enumerate(table)]
    section=loft_line(controls,ends[key],stations)
    def dims(z):return section(z)[:5]
    def sweep(z,y):
        _,k,_,h,_,setback=section(z)
        return setback*(h-y)/max(.001,h-k)
    ts=sorted(set(sample(table,5)+[z for a,b,w in openings for z in [a,b]]))
    lo,hi=ts[0],ts[-1]
    def xyz(z,s,q):
        w,k,c,h,d=dims(z)
        t=(z-lo)/(hi-lo)
        tumble=turn*max(0,(t-.52)/.48)**1.4
        p=max(0,1-t/.265)**2
        # The forward topside flares outward while the afterbody rolls in.
        radius=w*(1-.092*(1-q)**2-.323*p*(1-q)**.82+tumble*(1-q**2.62))
        if key=='aquarama':
            # Narrow waterplane and flared forefoot. The chrome rail turns
            # around the tail and follows a different curve from the chine.
            fall=max(0,(z-3.72)/.67)
            # Breadths are the actual sheer line. Flare below it fades
            # continuously towards midships without a second shoulder.
            flare=max(0,1-t/.51)**2
            radius=w*(1-.141*(1-q)**1.31-.555*flare*(1-q)**.88)
            radius-=.071*math.exp(-((z-.07)/1.392)**2)*math.sin(pi*q)**.65
            radius+=.12*math.exp(-((z-2.141)/1.16)**2)*(1-q)**3.65
            radius-=.084*math.exp(-((z-2.286)/.774)**2)*math.sin(pi*q)**.64
            radius+=max(0,(t-.48)/.52)**1.4*turn*(1-q**2.62)
            return (s*radius,mix(c,h,q),z-.137*(1-q)*fall+sweep(z,mix(c,h,q)))
        return (s*radius,mix(c,h,q),z-rake*(1-q)*t**9+sweep(z,mix(c,h,q)))
    def deck(z,x,dy=0):
        w,k,c,h,d=dims(z)
        if key=='aquarama':w=abs(xyz(z,1,1)[0])
        return (x,h+d*(1-(x/w)**2)+dy,z)
    def line(z,s):
        w,k,c,h,d=dims(z)
        x,y,v=xyz(z,s,0)
        step=max(0,(z-3.73)/.66) if key=='aquarama' else 0.
        f=sweep(z,k)-sweep(z,c)
        return [(0,k,v+f+.14*step),(.1*x,k+.003,v+.96*f+.12*step),
                (.57*x,mix(k,c,.54),v+.46*f+.06*step),(.947*x,c+.008,v),(x,c,v)]+[
            xyz(z,s,q) for q in [.12,.22,.33,.52,.71,.83,.94,.98,1]]
    # Sample the original section, including its longitudinal rake, so the
    # strakes cannot float clear of the forefoot as the vee changes.
    def bottom_at(row,f):
        for i,(l,r) in enumerate(zip((0,.1,.57,.947),(.1,.57,.947,1))):
            if f<=r:
                return Vector(row[i]).lerp(Vector(row[i+1]),(f-l)/(r-l))

    bow_checks[key]=bow_sections(dict(sheer=[xyz(z,1,1) for z in ts],
                                      bottom=[line(z,1)[0] for z in ts]),plan['length'])
    if key=='aquarama':
        first=line(lo,1)
        guard=[(0,y,z) for _,y,z in reversed(first[4:])]
        guard.extend((0,*line(z,1)[0][1:]) for z in ts if z<=-3.93)
        rail('inox',guard,.021,11)
    for s in (-1,1):
        rows=[line(z,s) for z in ts]
        surface('belly',[r[:5] for r in rows],False,s<0)
        for a,b,m in stripe:
            strip(m,ts,lambda z,u:xyz(z,s,mix(a,b,u)),s,5)
        for q,mat,r in [(1,'inox',.017),(.973,finish,.009)]:
            rail(mat,[xyz(z,s,q) for z in ts],r,7)
        for z in [lo,hi]:
            pts=line(z,s)+[deck(z,s*dims(z)[0]*u) for u in span(.875,0,8)]
            shellcap('belly' if key=='aquarama' and z==hi else finish,pts,(s==1)==(z==lo))
        # Open wells leave the instrument cards and interior unobstructed.
        cuts=sorted(set([lo,hi]+[v for a,b,w in openings for v in [a,b]]))
        for a,b in zip(cuts,cuts[1:]):
            w=next((w for p,q,w in openings if p<=a and b<=q),0)
            start=lambda z:w(z) if callable(w) else w
            zs=[z for z in ts if a<=z<=b]
            strip(deckpaint,zs,lambda z,u:deck(z,s*mix(abs(xyz(z,1,1)[0]),start(z),u)),s,11)
            if w:
                rail('inox',[deck(z,s*start(z),.006) for z in zs],.012,7)
        for x in (.32,.58,.792):
            path=[]
            for z,row in zip(ts,rows):
                ramp=min(1.,((z-lo)/(hi-lo)-.055)/.105)
                if ramp<=0:continue
                t=ramp*ramp*(3-2*ramp)
                # The rounded lifting edge grows out of the parent surface.
                depth=.018*t
                mid=bottom_at(row,x)
                half=min(.04,depth/max(.08,abs(row[4][0])))
                left=bottom_at(row,x-half)
                right=bottom_at(row,x+half)
                path.append([left,mid-Vector((0,depth,0)),right-Vector((0,depth,0)),right])
            surface('belly',path,False,s<0)
    # Lamps are installed on the actual cambered surface.
    x,z={'aquarama':(.045,-4.186),'aster':(.058,-5.553),
         'sport':(.079,-2.842),'offshore':(.063,-6.065)}[key]
    bow_lights(deck(z,x))
    return dims,deck,xyz

def screen(z,h,w,rise,rake,tail,chrome='inox',gap=0,arc=.68,fall=.066):
    # Swept wraparound windscreen with a triangular quarter light.
    def p(s,t,u):
        a=u*1.47
        if key=='aquarama':
            # Raised centre bows down into the nearly vertical side posts.
            return (s*(w-.089*t)*sin(a),h+t*rise-fall*u**1.53*(1+t*.594),z+t*rake+arc*(1-cos(a))-.018*u**2+.047*math.sin(pi*u)**2)
        return (s*(w-.044*t)*sin(a),h+t*rise-fall*u*u*(1+t*.48),z+t*rake+arc*(1-cos(a)))
    for s in [-1,1]:
        us=span(gap,1,29)
        strip('glass',us,lambda u,t:p(s,t,u),-s,4)
        for t in (0,1):
            rail(chrome,[p(s,t,u) for u in us],.018 if t else .023)
        end=(s*w,h-fall-.018,tail)
        panel('glass',[p(s,0,1),p(s,1,1),end],s<0)
        rail(chrome,[p(s,1,1),end,p(s,0,1),p(s,1,1)],.014)
        if gap or s==1:rod(chrome,p(s,0,gap),p(s,1,gap),.012)
        if key=='sport':
            for t in (0,1):rod(chrome,p(s,t,gap),p(s,t,0),.014)
            for t in (.15,.81):rod('inox',p(s,t,gap),p(s,t+.092,gap),.016,10)
        if key=='aquarama':
            trimline('inox',p(s,0,.434),p(s,.44,.28),.008)
            rail('shadow',[p(s,t,.135+.34*t) for t in span(.065,.75,12)],.009,6)
            rod('inox',p(s,.0,.831),p(s,1,.831),.013)
    if gap:
        panel('glass',[p(s,t,gap) for s,t in [(-1,0),(1,0),(1,1),(-1,1)]])

def aquarama():
    # 1974 Special. Raked stem, raised bow, lowered aft deck and radiused shoulders.
    suit(base=('mahogany','8e3f24',.19,.04),top=('mahogany','b36436',.2,.03),
         veneer=('mahogany','914524',.183,.03),belly='f0eee2',lagoon=('leather','62cdca',.42,.02),
         cream=('leather','fff2d6',.45,.02),caulk='f7d8a1',glass=('glass','85c2cf',.09,.11))
    data=[(-4.39,.012,1.306,1.339,1.375,.002),(-4.33,.127,1.161,1.259,1.382,.015),
          (-4.03,.49,.715,.94,1.403,.056),(-3.48,.862,.286,.661,1.406,.088),
          (-2.67,1.121,.039,.488,1.381,.095),(-1.72,1.238,-.047,.389,1.345,.087),
          (-.45,1.306,-.043,.352,1.265,.079),(.54,1.292,-.044,.33,1.206,.066),
          (1.66,1.186,-.035,.304,1.129,.054),(2.65,1.093,-.027,.276,1.053,.04),
          (3.53,.968,-.027,.243,.96,.034),(3.922,.882,-.026,.218,.861,.03),
          (4.11,.887,-.025,.186,.765,.02),(4.27,.901,-.024,.164,.641,.016),
          (4.39,.919,-.023,.144,.49,.008)]
    def cut(z):
        return stations([(1.521,.794),(1.653,.962),(1.93,1.028),(2.832,.947),(3.605,.762),(3.733,.656)],z)[0]
    dim,deck,side=monocoque(data,'base',[(0,.16,'belly'),(.16,.211,'lagoon'),(.211,1,'base')],'top',
                            [(-1.264,1.437,1.079),(1.521,3.733,cut)],.146)
    # Blonde seams are parallel along the centre planks. Ends follow the margin board.
    for s in [-1,1]:
        for j in range(19):
            x=.039+.061*j
            zs=[z for z in span(-4.36,-1.269,98) if dim(z)[0]>x+.124]
            if len(zs)>1:strip('caulk',zs[::4]+[zs[-1]] if len(zs)%4!=1 else zs[::4],
                                 lambda z,u:deck(z,s*(x+.004*u),.003),s)
        for d in [.078,.086]:
            rail('caulk',[deck(z,s*(dim(z)[0]-d),.002) for z in span(-4.303,-1.269,51)],.003,5)
        rail('inox',[side(z,s,min(1,(.585-.093*(z-1.354)/3.036-dim(z)[2])/(dim(z)[3]-dim(z)[2]))) for z in span(1.354,4.39,48)],.016,8)
        # Fluted air scoops, perforated grille, oval forward running lights.
        for z in (1.69,2.314):
            x,y,_=side(z,s,.735)
            globe('inox',(x,y,z),(.049,.05,.135))
            globe('shadow',(x+s*.031,y-.012,z+.046),(.034,.036,.083))
        rail('inox',[side(z,s,.756) for z in span(1.077,2.841,25)],.006,6)
        for z in (-2.531,3.26):
            x=dim(z)[0]-.141 if z<0 else .58
            cleat(s*x,deck(z,x)[1],z,.84)
        x,y,_=side(-3.242,s,.744)
        globe('inox',(x,y,-3.242),(.048,.053,.133))
        globe('glass',(x+s*.029,y,-3.245),(.035,.044,.096))
        lettering('inox','Riva',lambda u,v:tuple(Vector(side(-.421-s*.36*(u-.5),s,.68+.13*v))+Vector((s*.005,0,0))),'segoesc',4)
        exhaust(s*.798,.307,4.252,.071)
        # Cockpit and upholstered aft sun well.
        rail('lagoon',[deck(z,s*1.061,.012) for z in span(-.922,1.42,19)],.045,9)
        zs=span(1.521,3.733,36)
        strip('lagoon',zs,lambda z,t:(s*cut(z),deck(z,cut(z))[1]-.224*t,z),s)
        rail('ivory',[deck(z,s*cut(z),.01) for z in zs],.016)
        strip('lagoon',zs,lambda z,t:(s*mix(cut(z),.198,t),dim(z)[3]-.097+.016*sin(t*pi),z),s,7)
        strip('cream',zs,lambda z,t:(s*.2*(1-t),dim(z)[3]-.087,z),s,4)
        rail('ivory',[(s*.198,dim(z)[3]-.084,z) for z in zs],.006,6)
        rail('inox',[deck(z,s*.319,.056+max(0,z-4.03)*.174) for z in span(3.728,4.308,20)],.022)
        strip('cream',span(3.733,4.39,17),lambda z,t:deck(z,s*.253*(1-t),.009),s,4)
        for z in [-2.234]:
            x=.558*s;y=deck(z,x)[1]
            stud('inox',(x,y,z),.126,.013)
            stud('shadow',(x,y+.011,z),.111,.006)
            for i in range(-5,6):
                a=(.111**2-(i*.019)**2)**.5
                rail('inox',[(x+v*a,y+.022,z+i*.019) for v in [-1,1]],.006,6)
    # Chrome stem, safety rail and deck hardware.
    rail('inox',[(-.92,.49,4.39),(0,.503,4.399),(.92,.49,4.39)],.019,9)
    for a,b,mat in [(0,.12,'lagoon'),(.12,.204,'base')]:
        strip(mat,span(-.919,.919,32),lambda x,t:(x,.282+mix(a,b,t),4.404-.021*(x/.92)**2),1,3)
    box('base',(0,.891,3.737),(1.344,.195,.037),.016)
    globe('inox',(0,1.403,-4.243),(.097,.058,.195))
    for z in [-3.34,-2.547]:
        cleat(0,deck(z,0)[1],z)
    for r,h,m in [(.063,.015,'inox'),(.04,.08,'veneer'),(.045,.136,'inox')]:stud(m,(0,1.462,-2.087),r,h)
    rod('inox',(0,1.574,-2.087),(0,1.837,-2.146),.009)
    globe('inox',(0,1.837,-2.146),(.025,.025,.025))
    screen(-1.917,1.445,1.152,.469,.433,-.154,arc=.515,fall=.133)
    rod('inox',(-1.121,1.311,-1.148),(-1.121,1.832,-1.148),.017)
    globe('inox',(-1.121,1.847,-1.148),(.068,.067,.068))
    # The sole is narrower than the sheer. A rectangular liner protrudes
    # through the flared hull below the dash and at the back bench.
    well(-1.281,1.486,.877,.495,1.037)
    for s in (-1,1):
        strip('veneer',span(-1.28,1.48,24),lambda z,t:(s*(.87+.186*t),.81+.378*t,z),-s,4)
        rail('inox',[(s*1.014,1.13,z) for z in span(-1.267,1.432,9)],.012,7)
    for s in [-1,1]:
        for i in range(29):box('lagoon',(s*1.01,1.091,-1.187+.089*i),(.084,.192,.088),.014)
    for x,w in [(-.533,.676),(.563,.877)]:
        box('hide',(x,.689,-.626),(w*.81,.259,.414),.044)
        cushion((x,.868,-.64),w,.521,.151,'cream',False,8)
        box('lagoon',(x,1.073,-.396),(w,.436,.141),.064)
        box('veneer',(x,1.07,-.316),(.736*w,.221,.038),.015)
        for i in range(9):box('cream',(x+w*(i-4)*.103,1.089,-.468),(.102*w,.394,.122),.036)
        rail('ivory',[(x+w*u,1.281,-.457-.285*u*u) for u in span(-.47,.47,21)],.024)
    cushion((0,.737,.994),1.955,.568,.184,'cream',False,20)
    for i in range(22):
        box('cream',((i-10.5)*.09,1.071,1.316),(.09,.459,.157),.031)
        box('lagoon',((i-10.5)*.09,1.126,1.531),(.09,.234,.079),.023)
    for s in (-1,1):
        rail('cream',[(s*u,1.304-.105*u*u,1.419) for u in span(.056,.968,21)],.061,12)
        rail('ivory',[(s*u,1.26-.105*u*u,1.465) for u in span(.03,.969,21)],.009,6)

def deck_hatch(deck,x,z,w,d):
    # A level glass panel over a coaming scribed to the curved deck.
    outline=[(x+a*w/2,z+b*d/2) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1),(-1,-1)]]
    rim=[(mix(x0,x1,t),mix(z0,z1,t)) for (x0,z0),(x1,z1) in zip(outline,outline[1:]) for t in seq(8)[:-1]]
    rim.append(rim[0])
    lip=max(deck(v,u)[1] for u,v in rim+[(x,z)])+.012
    surface('shadow',[[deck(v,u,-.008),(u,lip,v)] for u,v in rim],False)
    hatch((x,lip,z),w,d)

def camira():
    """Windy 39 Camira LEVANTER. Long window band, stepped transom, opening cabin."""
    suit(base='eeeae1',top='fcf8ef',belly='172336',cream=('leather','86807b',.72,.016),
         welt='e6e2d9',carpet='a69379',navy='152838')
    data=[(-5.995,.027,1.75,1.85,1.931,.01),(-5.882,.176,1.369,1.609,1.953,.025),
          (-5.546,.543,.976,1.312,1.977,.063),(-4.712,1.112,.377,.964,1.964,.116),
          (-3.844,1.438,.021,.771,1.91,.146),(-2.431,1.723,-.157,.647,1.847,.152),
          (-1.048,1.821,-.161,.571,1.793,.134),(.625,1.845,-.099,.504,1.679,.112),
          (2.611,1.805,-.068,.472,1.519,.09),(4.136,1.751,0,.436,1.482,.081),
          (4.646,1.689,.02,.438,1.424,.063),(4.87,1.673,.034,.419,.582,.035),
          (5.941,1.644,.562,.611,.752,.014),(5.995,1.56,.589,.619,.753,.016)]
    dim,deck,side=monocoque(data,'base',[(0,.097,'belly'),(.097,.943,'base'),(.943,.966,'inox'),(.966,1,'top')],
                            'top',[(-.296,4.708,1.477)])
    for s in (-1,1):
        for a,b in [(-3.718,-1.691),(-1.671,.414),(.434,2.211)]:
            def window(z,u):
                fall=.034*max(0,z+.349)
                t=mix(.584-fall,.813-fall,u)
                x,y,_=side(z,s,t)
                return (x+s*.027,y,z+.072*(1-u))
            strip('navy',span(a,b,24),window,s,4)
        rail('inox',[side(z,s,.326) for z in span(-4.896,4.63,32)],.019)
        for z in [-5.68,-4.781,-3.749,-2.114,-.745]:
            x=dim(z)[0]-.064
            p=Vector(deck(z,s*x))
            rod('inox',p,p+Vector((s*.047,.477+max(0,-z-2)*.033,.0)),.016)
        rail('inox',[(s*.17,2.709,-5.813),(s*.325,2.654,-5.82)]+[
            deck(z,s*(dim(z)[0]-.017),.477+max(0,-z-2)*.033)
            for z in span(-5.75,-.74,46)]+[deck(-.551,s*1.704)],.019)
        rail('inox',[(s*.17,2.709,-5.813),(s*.12,2.612,-5.824),(s*.204,2.456,-5.83)],.017)
        rail('inox',[(s*.204,2.456,-5.83),(s*.333,2.293,-5.8),deck(-5.517,s*.456)],.016)
        rail('inox',[(s*.203,1.563,-5.823),(s*.261,1.479,-5.984),(s*.132,1.446,-6.049)],.024)
        panel('inox',[(0,1.421,-6.061),(s*.231,1.456,-6.006),(s*.207,1.536,-5.901),(0,1.54,-5.752)])
        for z in [-5.262,-.844,4.531]:cleat(s*(dim(z)[0]-.152),deck(z,dim(z)[0]-.152)[1],z,1.24)
        deck_hatch(deck,.417*s,-2.704,.508,.721)
        for i in range(10):
            x=.058+.114*i
            box('teak',(x*s,.802,5.439),(.11,.039,.955),.009)
        box('base',(s*1.478,1.336,.596),(.179,.951,1.932),.059)
        rail('inox',[(s*1.605,1.378,2.172),(s*1.605,1.518,2.303),(s*1.605,1.318,4.214),(s*1.605,1.168,4.317)],.019)
        for j in range(3):
            box('teak',(1.396*s,.802,5.072+j*.354),(.388,.037,.348),.01)
    # Recessed hawse and polished anchor shank through the stem.
    rod('shadow',(0,1.699,-5.457),(0,1.623,-5.753),.067,24)
    rod('inox',(0,1.673,-5.58),(0,1.478,-6.019),.038,24)
    ring('inox',0,1.623,-5.743,.067,.01,28,8)
    deck_hatch(deck,0,-3.84,.76,.564)
    screen(-.974,1.998,1.639,.62,.815,3.124,'shadow',arc=1.272,fall=.042)
    for s in (-1,1):
        # Continue the black quarter-light sill along the side deck.
        strip('shadow',span(.13,3.124,16),
              lambda z,t:(s*1.637,mix(deck(z,1.637)[1]-.016,1.958,t),z),s,4)
        rail('inox',[(s*1.637,1.955,.132),(s*1.637,1.955,3.124)],.013,8)
        strip('top',seq(32),lambda u,t:(s*1.639*sin(1.47*u),mix(1.991-.042*u*u,
              deck(-.974+1.272*(1-cos(1.47*u)),1.639*sin(1.47*u))[1]-.01,t),
              -.974+1.272*(1-cos(1.47*u))),s,3)
    well(-.411,4.77,1.461,.869,1.336)
    # Companionway with teak treads outboard of the double chart displays.
    box('base',(0,1.428,-.417),(2.956,1.105,.18),.072)
    box('shadow',(-1.04,1.384,-.305),(.736,.951,.093),.046)
    for i in range(4):
        box('base',(-.53,1.112+i*.241,.213-.127*i),(.251,.14,.248),.024)
        box('teak',(-.53,1.184+i*.241,.213-.127*i),(.227,.011,.197),.005)
    for x,w in [(.481,1.216),(-1.035,.689)]:
        box('top',(x,1.239,.696),(w,.729,.705),.093)
        cushion((x,1.638,.583),w,.628,.162,'cream',True,2)
        box('cream',(x,1.783,.944),(w,.479,.203),.095)
        box('top',(x,1.375,1.063),(w,.782,.12),.054)
    # Semicircular dinette and pedestal.
    for y,h,ra,rb,m in [(1.076,.439,.764,1.252,'top'),(1.276,.144,.735,1.249,'cream'),(1.491,.367,1.104,1.26,'cream')]:
        def edge(a,r,k):return (r*sin(a),y+k*h,2.765-.92*r*cos(a))
        path=span(-1.223,1.223,42)
        surface(m,[[edge(a,r,k) for k,r in [(-.5,ra),(.5,ra),(.5,rb),(-.5,rb),(-.5,ra)]] for a in path])
    rod('inox',(0,.891,2.627),(0,1.516,2.627),.063)
    box('veneer',(0,1.54,2.627),(1.269,.086,.733),.039)
    box('base',(0,1.17,4.046),(2.36,.548,1.693),.126)
    for x in [-.742,0,.742]:box('cream',(x,1.531,4.091),(.742,.231,1.644),.082)
    box('cream',(0,1.646,3.376),(2.216,.424,.216),.096)
    logo('brushed','LEVANTER',0,1.229,4.898,1.034,.112)
    for j in [-1,1]:rod('inox',(j*.574,.751,4.986),(j*.574,.757,5.843),.02)

def spx():
    suit(base='f6f1e7',top='f9f7ef',belly='e6e3d8',cream=('leather','f4f4eb',.48,.02),
         welt='575761',insert=('leather','999a96',.471,.012))
    table=[(-2.972,.038,1.026,1.063,1.115,.004),(-2.886,.459,.946,1.007,1.141,.017),
           (-2.658,.813,.784,.872,1.188,.036),(-2.33,1.028,.565,.721,1.226,.044),
           (-1.591,1.196,.273,.51,1.255,.04),(-.738,1.256,.14,.4,1.233,.039),
           (.022,1.27,.102,.373,1.178,.038),(1.266,1.246,.095,.352,1.099,.027),
           (2.138,1.202,.088,.341,.985,.014),(2.423,1.185,.118,.296,.724,.008),
           (2.972,1.063,.206,.325,.709,.009)]
    dim,deck,side=monocoque(table,'base',[(0,.909,'base'),(.909,.953,'shadow'),(.953,1,'top')],'top',
        [(-2.421,-.772,lambda z:mix(.804,1.0,(z+2.421)/1.649)),(-.772,1.84,1.036)],.061)
    well(-.881,1.872,.91,.521,1.053)
    # The bow floor and forward edge of the seats follow the rising vee.
    for s in (-1,1):
        for x in range(6):
            strip('teak',span(-2.21,-.834,17),lambda z,t:(s*(x+.93*t)*.071,.55+.23*((z+.834)/1.376)**2,z),-s)
        strip('base',span(-2.29,-.913,17),
            lambda z,t:(s*(.406+.411*t),.553+.227*((z+.913)/1.377)**2+.138*t,z),-s,7)
    for s in [-1,1]:
        rail('shadow',[side(z,s,.935) for z in sample(table)],.014)
        for z in [-2.441,-.593,1.94]:cleat(s*(dim(z)[0]-.086),deck(z,dim(z)[0]-.086)[1],z,.821)
        x,y,_=side(.007,s,.621)
        globe('inox',(x,y,.007),(.022,.061,.163))
        globe('shadow',(x+s*.012,y,.007),(.021,.051,.157))
        sideword('white','Sea Ray',s,abs(x)+.036,y,.007,.213,.051,'segoesc')
        box('base',(s*.643,.918,-.636),(.797,.765,.506),.061)
        box('hide',(s*.611,1.354,-.598),(.742,.089,.512),.035)
        box('base',(s*.643,.798,-1.513),(.411,.148,1.134),.057)
        box('cream',(s*.661,.906,-1.62),(.419,.132,1.282),.064)
        box('insert',(s*.863,1.028,-1.563),(.098,.205,1.283),.045)
        box('cream',(s*.643,1.021,-.927),(.704,.434,.143),.056)
        box('base',(s*1.004,.888,.545),(.154,.673,2.52),.033)
        trimline('shadow',(s*.882,.995,-2.174),(s*.882,.995,-1.057),.027)
        box('insert',(s*.754,.701,2.539),(.721,.056,.525),.021)
        for z in [2.403,2.497,2.591,2.685]:box('shadow',(s*.754,.732,z),(.691,.004,.004))
        for z in [1.052,1.293]:
            stud('inox',(s*1.123,1.101,z),.07,.009)
            stud('shadow',(s*1.123,1.111,z),.055,.009)
    # Fascias join the windscreen sill to the open bow's two consoles.
    for s in (-1,1):
        def sill(u,v):
            angle=1.47*u
            return (s*1.089*sin(angle),mix(1.11,1.355-.054*u*u,v),-1.289+.574*(1-cos(angle)))
        strip('base',span(.24,1,26),sill,-s,3)
        for u in (.24,1):
            a,b=sill(u,0),sill(u,1)
            panel('base',[a,b,(b[0],b[1]-.042,b[2]+.245),(a[0],a[1],a[2]+.245)],s<0)
    screen(-1.289,1.355,1.089,.267,.452,.423,'shadow',.13,arc=.574,fall=.054)
    # SPX display boat. Photos 56, 59, 60, 63, 64, 68, 71 and 78.
    # Recessed port swim ladder, folded against the platform.
    box('shadow',(-.732,.721,2.673),(.46,.018,.565),.008)
    box('base',(-.732,.743,2.672),(.396,.037,.459),.016)
    for x in [-.928,-.536]:
        rod('inox',(x,.781,2.438),(x,.781,2.929),.022,16)
        rod('inox',(x,.747,2.438),(x,.783,2.438),.021,12)
        disc('shadow',x,.781,2.93,.017,.007,16)
    for z in [2.455,2.492,2.529]:
        rod('inox',(-.924,.781,z),(-.54,.781,z),.015,16)
        box('hide',(-.732,.79,z),(.289,.019,.025),.005)
    # Locker lid, cup and polished stay on the port side.
    box('shadow',(-.623,1.403,-.622),(.428,.018,.324),.008)
    box('insert',(-.623,1.413,-.622),(.404,.008,.3),.003)
    stud('shadow',(-.619,1.417,-.493),.016,.005)
    stud('brushed',(-.332,1.405,-.693),.061,.012)
    stud('shadow',(-.332,1.417,-.693),.054,.003)
    # Curved grip mounting flanges
    for s in [-1,1]:
        box('base',(s*.866,1.157,-1.845),(.136,.161,.223),.048)
    # Lined bolster, contrasting insert and speakers flanking the bow.
    box('cream',(0,1.075,-2.324),(1.22,.202,.139),.049)
    box('insert',(0,1.124,-2.263),(1.084,.044,.023),.011)
    for s in [-1,1]:
        x=s*.274
        rod('inox',(x,1.39,-.672),(s*.233,1.573,-.889),.011,12)
        rod('shadow',(s*.233,1.573,-.889),(s*.215,1.591,-.863),.017,10)
        box('inox',(s*.213,1.352,-1.272),(.058,.019,.069),.006)
        rod('inox',(s*.213,1.366,-1.272),(s*.211,1.378,-1.291),.008,8)
        stud('inox',(s*.211,1.381,-1.291),.014,.005)
        stud('brushed',(x,1.39,-.672),.026,.016)
        rod('inox',(s*1.092,1.221,.356),(s*1.125,1.221,.356),.024,14)
        box('inox',(s*1.104,1.231,.372),(.039,.075,.031),.005)
        # Bow grab handles rake up toward the speakers.
        rail('hide',[(s*.8,1.204,-1.882),(s*.769,1.174,-1.866),
                     (s*.748,1.102,-1.826),(s*.77,1.04,-1.757),
                     (s*.802,1.033,-1.721)],.014,9)
        z=-1.928
        rod('brushed',(s*.813,1.049,z),(s*.80,1.049,z),.094,26)
        rod('shadow',(s*.8,1.049,z),(s*.795,1.049,z),.083,26)
        for a in range(6):
            rod('brushed',(s*.791,1.049,z),(s*.791,1.049+.082*sin(a*pi/3),z+.082*cos(a*pi/3)),.005,6)
        rod('insert',(s*.792,1.049,z),(s*.787,1.049,z),.024,16)
        stud('brushed',(s*.826,1.139,-1.62),.056,.01)
        stud('shadow',(s*.826,1.149,-1.62),.049,.003)
        box('cream',(s*.883,.776,1.167),(.293,.17,.803),.054)
        box('cream',(s*.977,.992,1.16),(.141,.37,.802),.049)
    box('cream',(0,1.106,1.828),(1.693,.194,.099),.047)
    lettering('shadow','Sea Ray',lambda u,v:(.224*(u-.5),1.074+.06*v,1.776),'segoesc',4)
    box('cream',(0,.926,-2.194),(.624,.129,.312),.044)
    for s in (-1,1):
        box('cream',(s*.512,.926,-2.194),(.393,.129,.312),.048)
    rail('hide',[(-.121,.827,-2.03),(-.07,.799,-2.013),(0,.788,-2.01),(.07,.799,-2.013),(.121,.827,-2.03)],.012,8)
    bucket(.583,.841,.344,.607,.524,'cream','insert')
    box('base',(-.629,.643,.274),(.632,.304,1.098),.044)
    cushion((-.629,.81,.251),.647,1.043,.164,'cream',False,3)
    box('insert',(-.629,1.008,-.222),(.649,.424,.17),.069)
    box('cream',(0,.837,1.491),(1.764,.176,.627),.068)
    box('base',(0,.927,1.834),(2.058,.521,.183),.045)
    box('cream',(0,1.037,1.954),(1.865,.377,.179),.061)
    box('insert',(0,1.112,1.865),(1.778,.073,.029),.014)
    for s in [-1,1]:
        # The bimini is folded aft in the side elevation of this hull.
        rail('inox',[(s*1.093,1.231,.348),(s*1.086,2.012,1.341),(s*1.039,2.057,1.408),(0,2.08,1.408)],.018)
        rod('inox',(s*1.091,1.182,1.334),(s*1.086,2.026,1.415),.015)
        rod('inox',(s*1.111,1.21,.51),(s*1.088,1.966,1.411),.016)
        rod('inox',(s*1.072,1.149,1.418),(s*1.066,1.946,1.556),.009)
        globe('hide',(s*1.051,2.096,1.47),(.096,.132,.115))
        for yy in (1.157,1.864):stud('brushed',(s*1.086,yy,1.38),.026,.018)
    rod('hide',(-1.057,2.052,1.414),(1.057,2.052,1.414),.102,24)
    for x in [-.832,-.234,.234,.832]:
        rod('shadow',(x-.021,2.052,1.414),(x+.021,2.052,1.414),.107,18)

def cigarette():
    """2018 42X, black topsides and red-edged longitudinal spear."""
    suit(base='fafaf3',belly='e0e0db',top='fcfaf4',obsidian='0d1017',red='d20f1e',welt='b51d23',
         cream=('leather','bbbdc1',.47,.05),slate=('leather','535863',.483,.01))
    data=[(-6.325,.028,1.076,1.207,1.282,.004),(-6.081,.181,.757,.956,1.321,.027),
        (-5.447,.46,.452,.744,1.39,.057),(-4.489,.751,.173,.601,1.398,.087),
        (-3.421,.956,.068,.542,1.395,.109),(-1.413,1.152,.019,.484,1.379,.131),
        (.722,1.207,.016,.445,1.342,.133),(1.72,1.22,0,.431,1.335,.158),
        (3.417,1.207,.014,.421,1.318,.116),(4.805,1.185,.016,.422,1.218,.08),
        (5.967,1.149,.021,.417,1.146,.052),(6.325,1.11,.031,.433,1.102,.043)]
    dim,deck,side=monocoque(data,'base',[(0,.215,'base'),(.215,.251,'red'),(.251,.281,'base'),(.281,.901,'obsidian'),(.901,1,'base')],'top',[(1.36,3.966,1.03)])
    for s in [-1,1]:
        for lo,hi,c in [(0,.883,'obsidian'),(.883,.925,'white'),(.925,1,'red')]:
            strip(c,span(-6.217,1.36,46),lambda z,t:deck(z,s*mix(lo,hi,t)*(.027+.279*math.sin(1.58*(z+6.219)/7.58)),.006),s,4)
        rail('inox',[side(z,s,.871) for z in span(-6.148,6.311,57)],.011,6)
        for z in [-4.112,.658,4.077,5.959]:
            x=dim(z)[0]-.076
            cleat(s*x,deck(z,x)[1],z,.721)
        for z in [2.216,3.911,4.186]:
            x=dim(z)[0]-.071
            stud('shadow',deck(z,s*x),.027,.007)
        lettering('brushed','Cigarette',lambda u,v:tuple(Vector(side(3.606-s*2.965*(u-.5),s,.373+.342*v))+Vector((s*.009,0,0))),'segoesc',5)
        oval('white',lambda u,v:tuple(Vector(side(5.62+.805*(u-.5),s,.317+.507*v))+Vector((s*.009,0,0))))
        lettering('red','1',lambda u,v:tuple(Vector(side(5.62-s*.145*(u-.5),s,.393+.376*v))+Vector((s*.023,0,0))),'ariblk')
        # Flush engine cover and longitudinal red pinstripes.
        def bonnet(z,u):
            return deck(z,s*u,.013+.245*math.sin(pi*(z-4.16)/2.138)**.81*(.98-.371*(u/.883)**4))
        for lo,hi,c in [(0,.202,'obsidian'),(.202,.224,'base'),(.224,.275,'red'),(.275,.959,'top')]:
            strip(c,span(4.162,6.295,41),lambda z,v:bonnet(z,mix(hi,lo,v)),s,5)
        rail('shadow',[bonnet(z,.961) for z in span(4.162,6.295,30)],.008)
        for z in [4.261,6.195]:stud('inox',bonnet(z,.782),.035,.007)
        exhaust(s*.804,.761,6.269,.092)
        # Triple-slot, billet boarding platform
        for z in span(6.326,6.607,5):box('brushed',(s*.678,.818,z),(.729,.072,.036),.009)
        for x in [.326,1.024]:box('inox',(s*x,.811,6.448),(.038,.062,.358),.013)
    # Ring emblems on the foredeck and the engine hatch.
    for z,sz in [(.856,.366),(5.917,.49)]:
        def decal(u,v,d=.0):
            x=(u-.5)*2*sz
            a=z+(v-.5)*sz
            h=deck(a,x)[1]
            if z>4:h+=.013+.245*math.sin(pi*(a-4.16)/2.138)**.81*(.98-.371*(x/.883)**4)
            return (x,h+d+.012,a)
        for r,c,d in [(1,'shadow',.001),(.926,'white',.005)]:
            strip(c,seq(34),lambda u,t:decal(.5+.5*r*t*cos(u*tau),.5+.5*r*t*sin(u*tau),d),1,6)
        lettering('red','1',lambda u,v:decal(.426+.132*u,.899-.798*v,.009),'ariblk')
        lettering('obsidian','CIGARETTE',lambda u,v:decal(.094+.811*u,.621-.241*v,.015),'ariblk')
    well(1.32,4.014,1.026,.556,1.261)
    screen(1.148,1.514,1.083,.252,.31,2.139,'obsidian',arc=.566,fall=.126)
    for s in [-1,1]:
        box('base',(s*.558,1.012,1.377),(.747,.884,.367),.094)
        box('obsidian',(s*.61,1.573,1.367),(.729,.076,.462),.036)
        bucket(s*.54,.915,2.482,.77,.749,'cream','slate')
        for q in (-1,1):rail('red',[(s*.54+q*.134,y,z) for y,z in [(.98,2.728),(1.44,2.817),(1.6,2.771)]],.013)
        for z in (2.281,3.116):
            rod('shadow',(s*1.024,.981,z),(s*.903,.981,z),.119,28)
            for i in range(-4,5):trimline('inox',(s*.897,.981+i*.021,z-.082),(s*.897,.981+i*.021,z+.082),.004)
    for x in [-.617,0,.617]:bucket(x,.846,3.466,.544,.573,'cream','slate')
