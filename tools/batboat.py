"""Guernsey V-13. Axes: X starboard, Y up, Z aft. One unit = one metre."""
def batboat():
    suit(base=('paint','f5f4ed',.213,.073),top=('paint','ffffff',.219,.046),belly='e1e2db',
         black='0c0f16',tip='f1270a',seam='29345a',signal='ff8401',vinyl='263557',goldleaf='cb9525',glass=('glass','32404d',.079,.262))
    # Keel, chine breadth and height, wing half span, leading edge, crown,
    # thickness of lip and concavity. Measurements from profile and front quarter.
    offsets=[
      (-3.65,.855,.004,.862,.008,.893,.904,.018,0),
      (-3.612,.787,.042,.821,.095,.895,.945,.042,.0),
      (-3.497,.688,.102,.794,.218,.911,.979,.058,.0),
      (-3.394,.615,.166,.767,.306,.924,.997,.067,.0),
      (-3.181,.457,.249,.721,.407,.945,1.019,.083,.0),
      (-2.753,.309,.387,.65,.511,.963,1.051,.109,.0),
      (-2.221,.178,.484,.559,.602,.978,1.071,.13,.0),
      (-1.516,.07,.557,.448,.67,.974,1.073,.155,.03),
      (-.853,.011,.605,.372,.714,.948,1.052,.168,.1),
      (-.29,.024,.625,.334,.748,.901,1.006,.175,.21),
      (.026,.008,.63,.314,.774,.867,.98,.158,.3),
      (.574,-.018,.634,.286,.851,.84,.953,.126,.52),
      (1.14,-.024,.642,.259,.986,.844,.951,.081,.66),
      (1.604,-.028,.651,.233,1.11,.854,.961,.067,.772),
      (2.332,-.074,.656,.205,1.221,.869,.944,.057,.877),
      (2.996,-.088,.65,.191,1.27,.89,.837,.052,.927),
      (3.292,-.094,.637,.185,1.268,.863,.764,.052,.965),
      (3.623,-.096,.618,.178,1.247,.849,.699,.055,1),
      (3.65,-.096,.612,.177,1.241,.846,.69,.052,1)]
    # Fair the visible nose. Keep the pressure surface on the original stations.
    # Let the keel run down to the first step without a hump below the cockpit.
    keel={-.853:.027,-.29:.004,.026:-.006}
    edge={-3.612:.905,-3.497:.924,-3.394:.937,-3.181:.951,-2.753:.968}
    visual=[(z,keel.get(z,k),c,h,w,edge.get(z,y),d,r,f) for z,k,c,h,w,y,d,r,f in offsets]
    dims=loft_line(visual,(-.30,.574),stations)
    steps=(.612,1.431)
    def notch(z):
        return sum(.109*math.exp(-((z-a)/(.036 if z<a else .115))**2) for a in steps)
    def shell(z,s=1,run=0,pressure=False):
        k,c,h,w,y,d,r,f=stations(offsets,z) if pressure else dims(z)
        k+=.048*run; h+=.048*run
        # The pressure mesh uses the same mould lines as the visible running surface.
        return [(0,k,z),(s*c*.075,k+.003,z),(s*c*.56,mix(k,h,.52),z),(s*c*.937,h-.003,z),
                (s*c,h,z),(s*(c+.053*(w-c)),mix(h,y,.4),z),
                (s*mix(c,w,.55),y-r,z),(w*s,y,z),(.64*w*s,mix(d,y,.26),z),(0,d,z)]
    def side(z,s,u,dist=0):
        k,c,h,w,y,d,r,f=dims(z)
        y0=h+sum(.048/(1+math.exp( min(60,-55*(z-a)))) for a in steps)+notch(z)
        # Convex forward sections melt into a hollow, concave afterbody.
        q=mix(1-(1-u)**1.39,.085*u+.915*u**3.22,f)
        dz=-.212*max(0,(z-2.21)/1.44)**3*q
        return (s*(mix(c,w-.32*r,q)+dist),mix(y0,y-.53*r,u),z+dz)
    def deck(z,s,u,extra=0):
        k,c,h,w,y,d,r,f=dims(z)
        dip=.148*f*math.exp(-((u-.505)/.271)**2)
        dz=-max(0,(z-2.21)/1.44)**3*(.212*min(1,u*2)+.113*sin(pi*u)**4)
        return (s*u*max(.001,w-.47*r),mix(d,y+.56*r,u**2.5)-dip+extra,z+dz)
    forward_keel=[]
    shellrows=[]
    for run,(a,b) in enumerate(zip((-3.65,*steps),(*steps,3.65))):
        zs=sorted(set(span(a,b,26)+[z for t in steps for z in span(t-.16,t+.282,22) if a<z<b]+ [t[0] for t in offsets if a<t[0]<b]))
        if not run:forward_keel=[shell(z)[0] for z in zs]
        shellrows.extend([[list(map(lambda v:round(v,5),p)) for p in shell(z,1,run,pressure=True)] for z in zs[::2]+([] if len(zs)%2 else [b])])
        for s in (-1,1):
            keel=[shell(z,s,run)[:5] for z in zs]
            surface('belly',keel,False,s<0)
            if run:surface('belly',[shell(a,s,run-1)[:5],keel[0]],False,s<0)
            surface('belly',[[base[-1],side(z,s,0,.0001)] for base,z in zip(keel,zs)],True,s<0)
            for x in [.235,.491,.744]:
                def strake(z):
                    k,c,h,*_=dims(z)
                    y=mix(k,h,x-.034)+run*.048
                    return [(s*c*u,v,z) for u,v in [(x-.04,y+.012),(x-.024,y-.019),(x+.071,y-.02),(x+.071,y+.047)]]
                surface('belly',[strake(z) for z in zs if z>-3.39],False,s<0)
    (OUT/'b24-hull.json').write_text(json.dumps(shellrows,separators=(',',':'))+'\n')
    for s in [-1,1]:
        zs=sorted(set(sample(offsets,5)+[-3.125,-.128,.438,1.431]+ [z for a in steps for z in span(a-.11,a+.251,19)]+[-.332,1.603]))
        if s==1:
            bow_checks[key]=bow_sections(dict(sheer=[(dims(z)[3],dims(z)[4]-.204*dims(z)[6],z) for z in zs],
                                              bottom=forward_keel),plan['length'])
        cut=zs.index(-3.125)
        for spans,m in [(zs[:cut+1],'tip'),(zs[cut:],'base')]:
            strip(m,spans,lambda z,u:side(z,s,u),s,14)
            def lip(z):
                k,c,h,w,y,d,r,f=dims(z)
                return [side(z,s,1),(s*w,y-.204*r,side(z,s,1)[2]),(w*s,y+.144*r,side(z,s,1)[2]),deck(z,s,1)]
            surface(m,[lip(z) for z in spans],True,s<0)
        # Red wing ends over a black pinstripe wrap around the trailing lip.
        wing=[z for z in zs if z>=1.604]
        strip('tip',wing,lambda z,u:tuple(Vector(deck(z,s,.73+.27*u))+Vector((0,.005,0))),s,9)
        strip('tip',wing,lambda z,u:tuple(Vector(side(z,s,.879+.121*u,.006))+Vector((0,.01,0))),s,6)
        # Wrap colour around the outermost radius, including the underside.
        strip('tip',wing,lambda z,u:tuple(Vector(lip(z)[1]).lerp(Vector(lip(z)[2]),u)+Vector((s*.004,0,0))),s,3)
        rail('tip',[(s*dims(z)[3],dims(z)[4],side(z,s,1)[2]) for z in wing],.039,8)
        rail('black',[side(z,s,.87,.008) for z in wing],.012,6)
        for a,b,start,m in [(-3.65,-3.125,0,'tip'),(-3.125,-.332,0,'top'),(-.332,1.603,.601,'top'),(1.603,3.65,0,'top')]:
            def top(z,u):
                ix=stations([(-.332,.138),(-.128,.362),(.438,.589),(1.431,.569),(1.603,.487)],z)[0]
                e=(ix if start else 0)/(dims(z)[3]-.47*dims(z)[6])
                return deck(z,s,mix(1,e,u))
            strip(m,[z for z in zs if a<=z<=b],top,s,21)
        for z,run in [(-3.65,0),(3.65,2)]:
            # Close the curving trailing edge in independent strips.
            points=shell(z,s,run)[:5]+[side(z,s,v) for v in span(0,.95,9)]+lip(z)+[deck(z,s,u) for u in span(.95,0,20)]
            for p,q in zip(points,points[1:]):
                panel('base' if run else 'tip',[(0,dims(z)[0]+.37*run,z),p,q],s<0)
        # Unframed numerals wrap around the flared forward panel.
        def plate(u,v,dh=.005):
            return side(-.481-s*.978*(u-.5),s,.174+.818*v,dh)
        lettering('black','V-13',lambda u,v:plate(.064+.872*u,.085+.819*v,.011),'arialbd')
        lettering('vinyl','CHANNEL',lambda u,v:side(2.634-s*.978*(u-.5),s,.512+.15*v,.011),'arialbd')
        lettering('goldleaf','EXPRESS',lambda u,v:side(2.634-s*1.028*(u-.5),s,.293+.184*v,.012),'arialbd')
        lettering('seam','bodyshops',lambda u,v:side(-2.307-s*.644*(u-.5),s,.464+.211*v,.013),'arial')
        lettering('tip','rainbow',lambda u,v:side(-1.669-s*.503*(u-.5),s,.472+.212*v,.012),'arial')
        for z in [-2.75,-1.521,1.752,2.822]:stud('inox',deck(z,s,.806),.023,.008)
        rail('seam',[deck(z,s,min(.934,.438/(dims(z)[3]-.47*dims(z)[6])),.009) for z in span(-.819,-.112,18)],.009)
    rail('inox',[deck(z,1,0,.014) for z in span(-2.817,-.326,31)],.009)
    for z in [-2.797,-1.802,-.63]:stud('inox',deck(z,1,0),.026,.028)
    # A shallow black coaming under the split, straight windscreen panels.
    for s in (-1,1):
        a,b,c,d,e,f,g,h=[(s*x,y,z) for x,y,z in [
           (0,1.125,-.467),(.405,.954,-.128),(.621,.883,.438),(.604,.977,1.69),
           (0,1.428,.244),(.406,1.324,.344),(.496,1.331,.666),(.496,1.284,1.414)]]
        for points in [(a,b,f,e),(b,c,g,f),(c,d,h,g)]:
            # Flat laminated faces, independent of the compound curves in the roof.
            p,q,r,t=map(Vector,points)
            normal=(q-p).cross(t-p).normalized()
            r-=normal*(r-p).dot(normal)
            pts=[p,q,r,t]
            middle=sum(pts,Vector())/4
            border=[v.lerp(middle,.105) for v in pts]
            panel('glass',border,s>0)
            if (r-Vector(points[2])).length>.0001:
                panel('black',[t,r,points[2]])
                panel('black',[q,points[2],r])
            for j in range(4):
                k=(j+1)%4
                panel('black',[pts[j],pts[k],border[k],border[j]])
                rail('black',[pts[j],pts[k]],.014)
                for u in span(.047,.95,6):globe('inox',pts[j].lerp(pts[k],u).lerp(middle,.055),(.006,)*3,6)
        # Roof panel bows gently above the flat door glass.
        surface('black',[[a,b,c,d],[(p[0]*.91,.775,p[2]) for p in [a,b,c,d]]],False)
        rail('black',[a,b,c,d],.021)
        box('carbon',(s*.296,.702,.037),(.584,.517,.113),.035)
        # Carry the flat header into the crowned roof without an open seam.
        front=[(s*.496*u,1.331+.15*(1-u*u),.666) for u in seq(12)]
        for p,q in zip(front,front[1:]):panel('black',[f,p,q],s<0)
        panel('black',[e,f,front[0]],s<0)
        rail('black',front,.013)
        rail('black',[e,f,g,h],.018)
        # The orange streamlined mirrors sit on black plinths at the lower
        # edge of the quarter lights. Each housing has a separate aft mirror.
        y0=1.008
        rail('black',[(s*.516,.962,.146),(s*.598,.966,.156),(s*.669,.999,.181)],.019,10)
        rod('signal',(s*.59,.973,.147),(s*.686,1.005,.168),.022,12)
        def mirror(t,a):
            x=.575+.117*t
            w=.085*(.08+.92*sin(1.59*t)**.63)
            return (s*(x+w*cos(a)),y0+.049*t+.65*w*sin(a),.018+.213*t-.034*cos(a)*t)
        surface('signal',[[mirror(t,a) for a in span(0,tau,22)] for t in seq(14)],True,s<0)
        back=[Vector(mirror(1,a)) for a in span(0,tau,22)[:-1]]
        panel('black',back,s<0)
        centre=sum(back,Vector())/len(back)
        panel('brushed',[pt.lerp(centre,.105)+Vector((0,0,.005)) for pt in back],s<0)
        rail('tip',[v+Vector((0,0,.002)) for v in back+[back[0]]],.005,6)
        # Orange edge of the escape hatch, black roof joint and metal catches.
        rail('signal',[Vector(v)+Vector((s*.014,.004,0)) for v in [c,g]],.011,7)
        rail('signal',[Vector(v)+Vector((s*.012,0,0)) for v in [d,h]],.009,7)
        rail('signal',[(s*.496*u,1.341+.15*(1-u*u),.68) for u in seq(12)],.009,7)
        for t in (.23,.76):
            base=Vector(c).lerp(Vector(d),t)+Vector((s*.014,.011,0))
            box('brushed',base,(.028,.037,.106),.005)
            for offset in (-.035,.035):
                globe('black',base+Vector((s*.015,0,offset)),(.006,)*3,8)
        # Anti-glare trim and rivets along the top of the windscreen.
        rail('seam',[Vector(a)+Vector((0,.005,0)),Vector(b),Vector(c)],.025,8)
        for start,end in ((e,f),(f,g),(g,h)):
            for u in span(.08,.92,7):
                globe('brushed',Vector(start).lerp(Vector(end),u)+Vector((.008*s,.016,-.007)),(.007,)*3,6)
        # Recessed sidewall between the coaming and the tub.
        strip('carbon',span(.317,1.605,12),lambda z,v:(s*(.53+.066*v),mix(.317,.874,v),z),s,3)
        box('carbon',(0,.659,.073),(1.149,.55,.055),.022)
        box('hide',(0,.952,.141),(1.042,.029,.201),.012)
        for z in [.12,1.29]:
            rod('shadow',(s*.475,.347,z),(s*.562,.848,z+.05),.023)
        rail('black',[(s*.569,.882,.412),(s*.581,.902,1.44),(s*.536,.927,1.687)],.029)
        panel('black',[c,d,(s*.562,.832,1.593),(s*.492,.886,1.642)])
        strip('black',span(1.414,1.78,10),lambda z,t:(s*mix(.47,.619-(z-1.414)*.167,t),mix(1.301-(z-1.414)*.325,.834,t),z),-s,7)
        strip('carbon',span(.666,1.414,16),lambda z,u:(s*.496*(1-u),1.331-.047*(z-.666)/.748+.15*(1-(1-u)**2)+.027*sin(pi*(z-.666)/.748),z),s,12)
        def roofheight(z):return 1.481-.047*(z-.666)/.748+.027*sin(pi*(z-.666)/.748)
        rail('seam',[(s*.043,roofheight(z),z) for z in span(.703,1.391,19)],.009)
        for z in [.773,1.281]:
            box('brushed',(s*.071,roofheight(z)+.006,z),(.086,.015,.045),.005)
        # Upper deck pinstripes and quarter-turn fasteners.
        rail('vinyl',[deck(z,s,.21,.012) for z in span(-2.141,-.622,22)],.006,6)
        for z in (-1.677,-.789):
            p=Vector(deck(z,s,.215,.014))
            stud('brushed',p,.017,.007)
            trimline('shadow',p+Vector((-.011,.009,0)),p+Vector((.011,.009,0)),.002)
        # Rear buttresses, air inlets and exit pipes.
        panel('black',[d,h,(s*.47,1.219,1.69),(s*.551,.846,1.703)])
        fairing=[(1.414,.49,1.414),(1.603,.516,1.37),(1.95,.477,1.187),(2.323,.413,1.006),(2.67,.302,.916)]
        def aft(z,u):
            w,y=stations(fairing,z)
            return (s*w*u,y-(y-.91)*u**2.7,z)
        strip('base',sample(fairing),lambda z,t:aft(z,1-t),s,16)
        rail('seam',[aft(z,.551) for z in span(1.775,2.623,20)],.011)
        for i in range(5):
            z=1.838+.056*i
            rail('shadow',[aft(z,u) for u in span(.225,.749,11)],.021,6)
        p,q=Vector((s*.261,.919,2.502)),Vector((s*.261,.719,3.975))
        rod('base',p,q.lerp(p,.566),.102,24)
        rod('shadow',p.lerp(q,.385),p.lerp(q,.494),.092,28)
        rod('inox',p.lerp(q,.43),q,.078,36)
        disc('shadow',q.x,q.y,q.z+.002,.069,.009,32)
        ring('inox',q.x,q.y,q.z,.074,.006,34,6)
        outline=[(2.041,.889),(2.479,1.044),(2.825,1.193),(2.886,1.184),(2.94,1.049),(2.945,.736),(2.432,.775)]
        panel('signal',[(s*.019,y,z) for z,y in outline],s<0)
        rail('signal',[(0,y,z) for z,y in outline],.021)
        bucket( .28*s,.408,1.074,.469,.702,'hide','carbon',True)
    rod('brushed',(0,1.265,1.705),(0,1.37,1.755),.007)
    box('carbon',(0,.303,.758),(1.156,.098,1.765),.055)
    box('shadow',(0,.673,1.59),(1.131,.74,.064),.021)
