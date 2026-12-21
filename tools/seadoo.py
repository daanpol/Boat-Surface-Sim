"""RXP-X 325 RS, single blue press ski. Station zero at mid length."""
def rxp():
    suit(ski='008ff0',cobalt='0074bc',saddle=('leather','008feb',.39,.015),red='fa1621',
         mat=('rubber','363841',.77,.013),bead=('rubber','181922',.49,.045),
         hood=('carbon','3a3b46',.392,.188),black='090b12',belly='076eb7')
    # LOA 3.318 m, rail to rail 1.25. Trailing deck, two footwells, deep forebody.
    mould=[(-1.659,.015,.474,.49,.559,.577),(-1.611,.189,.425,.465,.576,.611),
       (-1.481,.347,.32,.412,.608,.679),(-1.232,.482,.20,.333,.598,.706),
       (-.916,.568,.096,.264,.555,.724),(-.643,.611,.032,.205,.536,.642),
       (-.361,.625,.007,.189,.532,.552),(.12,.619,0,.172,.532,.55),
       (.595,.591,0,.142,.536,.591),(1.096,.561,.007,.129,.516,.589),
       (1.486,.538,.016,.138,.513,.568),
       (1.562,.512,.027,.169,.506,.546),(1.57,.49,.032,.187,.496,.556),
       (1.605,.424,.326,.383,.492,.538),(1.659,.367,.414,.43,.489,.511)]
    zs=sample(mould,6)
    dims=loft_line(mould,(-.29,.91),stations)
    for s in (-1,1):
        def row(z):
            b,k,h,y,d=dims(z)
            def pt(u,v):
                # The aft rubbing strip overhangs the jet shoe. Tuck the
                # submerged stern under the swim pad, leaving LOA unchanged.
                if z>1.41:
                    z0=z-.108*max(0,min(1,(.463-v)/.07))*((z-1.41)/.249)**2
                    return (s*b*u,v,z0)
                return (s*b*u,v,z)
            floor=mix(d,.432,min(1,max(0,(z+.74)*2.22)))
            return [pt(0,k),pt(.22,k+.022),pt(.25,k+.017),pt(.697,h+.019),pt(.772,h),
                    pt(.872,mix(h,y,.55)),pt(.923,y-.077),pt(.968,y-.071),pt(1,y-.049),pt(.998,y+.012),
                    pt(.955,y+.039),pt(.882,mix(d,y,.21)),pt(.801,d),pt(.716,d-.004),
                    pt(.644,floor),pt(.358,floor),pt(0,floor)]
        rows=[row(z) for z in zs]
        if s==1:
            bow_checks[key]=bow_sections(dict(sheer=[r[8] for r in rows],
                                              bottom=[r[0] for r in rows]),plan['length'])
        for a,b,c in [(0,4,'belly'),(4,7,'ski'),(7,10,'bead'),(10,14,'ski'),(14,16,'cobalt')]:
            surface(c,[q[a:b+1] for q in rows],a!=0,s<0)
        for i in [0,-1]:shellcap('bead',rows[i],s==(1 if i==0 else -1))
        # Wraparound impact bumpers and external adjustable sponsons.
        for start,end in [(-1.659,-1.523),(1.467,1.659)]:
            surface('mat',[[Vector(p)+Vector((.004*s,.004,0)) for p in row(z)[6:13]] for z in span(start,end,17)],True,s<0)
        def blade(z,v):
            y=stations([(.589,.032),(.749,.105),(1.301,.11),(1.484,.044)],z)[0]
            return (s*(dims(z)[0]-.028+.032*sin(v*pi)),.251+v*y,z)
        strip('bead',span(.589,1.484,24),blade,s,6)
        for z in [.766,.97,1.18,1.352]:
            p=Vector(blade(z,.531))
            rod('black',p,p+Vector((s*.014,0,0)),.028,14)
            rod('brushed',p+Vector((s*.014,0,0)),p+Vector((s*.02,0,0)),.011,6)
        lettering('black','SEA-DOO',lambda u,v:(s*(.912+.037*v)*dims(-.016-s*.882*(u-.5))[0],.338+.081*v,-.016-s*.882*(u-.5)),'ariblk')
        # Mat inserts with separate red edges and moulded drains.
        for start,end in [(-.297,.213),(.258,.816),(.839,1.213)]:
            def pad(z,u):
                return (s*mix(.232,.632*dims(z)[0],u),.441+.004*sin(pi*u),z)
            strip('mat',span(start,end,9),pad,s,4)
            rail('red',[pad(z,u) for z,u in [(start,0),(start,1),(end,1),(end,0),(start,0)]],.004,6)
            for z in [start+.046,end-.046]:stud('shadow',pad(z,.71),.012,.003)
        # Moulded cheek with an undercut air duct. The lettering sits on
        # the same inclined panel as the gel coat, above the black rail.
        def upper(z,t,offset=0):
            b,_,_,y,d=dims(z)
            return (s*(mix(.955,.882,t)*b+offset),mix(y+.039,mix(d,y,.21),t),z)
        def reg(u,v):
            z=-1.047-.294*s*(u-.5)
            b,_,_,y,d=dims(z)
            y1=mix(d,y,.21)
            if v<.56:return upper(z,v/.56,.014)
            return (s*(mix(.882,.801,(v-.56)/.44)*b+.014),mix(y1,d,(v-.56)/.44),z)
        # Lay individual digits across the curved shoulder without long
        # triangles cutting through the panel.
        for j,c in enumerate('AMR455N'):
            lettering('bead',c,lambda u,v:reg((j+.089+.822*u)/7,.088+.742*v),'arialbd',2)
        def flank(z,u):
            b,_,_,y,d=dims(z)
            t=(z+1.348)/.98
            crest=.027+.128*max(0,sin(pi*t))**.81
            return (s*b*(.807-u*.259),d+crest*u**.86-.008,z)
        strip('ski',span(-1.348,-.368,30),flank,s,4)
        def duct(u,t):
            z=-1.198+.235*u-.048*t
            x,y,_=flank(z,.11+.28*t)
            return (x+s*.003,y+.006,z)
        strip('black',seq(12),duct,s,4)
        rail('bead',[duct(u,.97) for u in seq(15)],.008)
        # Speaker housings narrow under the nose, rake aft and meet the
        # blue body on a hard chine. The perforated grilles face the pilot.
        speaker=[(-.818,.401,.628,.014,.017),(-.712,.442,.67,.092,.057),
                 (-.572,.463,.721,.123,.102),(-.445,.451,.728,.136,.128),
                 (-.389,.438,.712,.131,.131)]
        def pod(z,t):
            x,y,w,h=stations(speaker,z)
            return (s*(x+w*math.copysign(abs(cos(t))**.61,cos(t))),
                    y+h*math.copysign(abs(sin(t))**.74,sin(t)),z-.053*sin(t))
        ps=sample(speaker,4)
        surface('mat',[[pod(z,t) for t in span(0,pi,13)] for z in ps],True,s<0)
        surface('bead',[[pod(z,t) for t in span(pi,tau,13)] for z in ps],True,s<0)
        for z in [ps[0],ps[-1]]:panel('bead',[pod(z,t) for t in span(0,tau,26)[:-1]],(z==ps[0])==(s>0))
        def driver(u,v,d=0):
            return Vector((s*.438+u,.712+.918*v+.395*d,-.388-.395*v+.918*d))
        for r,d,m in [(.126,.007,'black'),(.115,.012,'mat'),(.105,.016,'bead')]:
            rod(m,driver(0,0,d-.012),driver(0,0,d),r,32)
        for i in range(-6,7):
            h=.0146*i
            w=(.104**2-h**2)**.5
            trimline('mat',driver(-w,h,.019),driver(w,h,.019),.0035)
        for i in range(6):
            a=i*tau/6
            globe('brushed',driver(.119*cos(a),.119*sin(a),.009),(.004,)*3,6)
        # Triangular, rear-facing mirrors with a wraparound ABS housing.
        base=[(.247,.878,-.822),(.28,.858,-.684),(.427,.876,-.697),(.452,.899,-.76)]
        crown=[(.263,.933,-.873),(.292,.974,-.667),(.442,.912,-.683),(.471,.916,-.746)]
        lower,upper=[[Vector((s*x,y,z)) for x,y,z in row] for row in (base,crown)]
        surface('bead',[lower+[lower[0]],upper+[upper[0]]],False,s<0)
        panel('black',lower,s<0)
        tip=Vector((s*.336,.965,-.766))
        for i in range(4):panel('mat',[upper[i],upper[(i+1)%4],tip],s<0)
        pane=[lower[1],upper[1],upper[2],lower[2]]
        centre=sum(pane,Vector())/4
        panel('brushed',[p.lerp(centre,.16)+Vector((0,.002,.006)) for p in pane],s==1)
        rail('bead',pane+[pane[0]],.006)
        rod('black',(s*.247,.825,-.748),(s*.342,.888,-.751),.048,10)
        # Angular cowl cut line, intake and red X cheek detail.
        def wing(z,u):
            w,h,d=stations([(-1.336,.085,.782,.701),(-1.212,.296,.857,.777),
                (-.922,.362,.978,.819),(-.708,.341,1.007,.806),(-.463,.239,.906,.714)],z)
            return (s*w*(1-.316*u),mix(d,h,u**.75),z)
        strip('bead',span(-1.336,-.463,31),wing,s,4,False)
        strip('black',span(-1.252,-.903,13),lambda z,v:wing(z,.073+.234*v),s)
        for d in (-1,1):rail('red',[Vector(wing(-1.18+.051*t,.281+.146*d*t))+Vector((s*.004,0,0)) for t in [-1,0,1]],.006,6)
        lettering('ski','SEA-DOO',lambda u,v:tuple(Vector(wing(-.903-s*.204*(u-.5),.545+.169*v))+Vector((.004*s,.004,0))),'ariblk')
        lettering('black','RXP',lambda u,v:(s*(.554-.044*v),.554+.025*v,1.24-.179*s*(u-.5)),'arialbi')
    # The cover is folded into a centre spine flanked by twin NACA recesses.
    # Each row follows the carbon lid out to the black lateral cheek.
    lid=[(-1.363,.017,.711,.744),(-1.333,.093,.72,.776),(-1.274,.173,.734,.821),
         (-1.159,.214,.774,.872),(-1.038,.246,.81,.931),(-.943,.267,.842,.965),
         (-.842,.273,.861,.969),(-.794,.264,.865,.999),(-.647,.23,.869,1.034),
         (-.58,.204,.804,.92),(-.492,.161,.718,.807)]
    def lidpt(s,z,t):
        w,b,h=stations(lid,z)
        g=max(0,1-((z+1.027)/.193)**2)
        depth=stations([(0,0),(.36,.085),(.49,.026),(.625,.156),(.693,.48),(.799,.42),(1.,1.)],t)[0]
        return (s*w*t,h-(h-b)*depth-.029*g*math.exp(-((t-.725)/.092)**2),z)
    for s in (-1,1):
        for a,b,tag in [(0,.36,'hood'),(.36,.49,'hood'),(.49,.625,'hood'),(.625,.8,'hood'),(.8,1,'bead')]:
            strip(tag,sample(lid,5),lambda z,t:lidpt(s,z,mix(a,b,t)),-s,4)
        strip('black',span(-1.194,-.864,21),lambda z,t:
              tuple(Vector(lidpt(s,z,.705+.062*(2*t-1)*sin(pi*(z+1.194)/.33)))+Vector((0,.004,0))),-s,6)
        rail('bead',[lidpt(s,z,.991) for z in sample(lid)],.007,6)
        for z in [lid[0][0],lid[-1][0]]:
            panel('bead',[lidpt(s,z,u) for u in seq(12)]+[(0,stations(lid,z)[1],z)])
        # Low splitter under the pointed leading edge.
        rail('bead',[(s*w,y,z) for z,w,y in [(-1.436,.001,.686),(-1.364,.16,.705),(-1.23,.25,.743),(-1.10,.284,.771)]],.018)
        panel('black',[(0,.686,-1.436),(s*.16,.705,-1.364),(s*.25,.743,-1.23),(0,.753,-1.23)],s<0)
        rail('black',[(s*.151,.862,-.611),(s*.16,.976,-.471),(s*.154,.989,-.407),(s*.147,.941,-.366)],.014)
        def cowl(u,v):
            return Vector((s*(.303-.052*u-.056*v),.79+.139*v-.035*u,-.666+.276*u))
        strip('mat',seq(7),cowl,s,5,False)
        lettering('ski','325',lambda u,v:tuple(cowl(.488-.498*s*(u-.5),.532+.28*v)+Vector((.004*s,.004,0))),'ariblk',2)
    # Flush crest set into the sloping nose of the lid.
    def crest(u,v,h):
        return (u,.827+.48*v+h,-1.282+v)
    for r,h,m in [(.046,.005,'inox'),(.041,.007,'bead')]:
        oval(m,lambda u,v:crest(r*(2*u-1),r*(2*v-1),h))
    lettering('white','BRP',lambda u,v:crest(.06*(u-.5),.019*(v-.5),.009),'arialbd')
    fair('ski',[(-.744,.148,.513,.763),(-.542,.372,.466,.858),(-.302,.216,.416,.842),
           (.074,.147,.401,.656),(.49,.176,.414,.633),(.92,.189,.412,.544),(1.37,.19,.433,.503)])
    fair('bead',[(-.348,.174,.652,.874),(-.133,.171,.524,.793),(.214,.165,.49,.695),
                 (.324,.184,.491,.746),(.538,.207,.491,.837),(.773,.192,.474,.636),(1.243,.161,.44,.504)])
    # Full depth bucket saddle with stitched side cheeks. Lift the aft pad
    # clear of the slope behind the seat, as on the blue press craft.
    seat=[(-.411,.125,.656,.847),(-.302,.184,.619,.928),(-.181,.194,.578,.938),
          (-.059,.194,.557,.921),(.047,.181,.537,.819),(.173,.179,.545,.782),
          (.273,.201,.591,.788),(.393,.206,.655,.805),(.515,.181,.686,.799),(.579,.105,.719,.764)]
    def seatline(s,z,t):
        w,b,h=stations(seat,z)
        return (s*w*math.copysign(abs(cos(t))**.61,cos(t)),mix(b,h,.5+.5*math.copysign(abs(sin(t))**.61,sin(t))),z)
    fair('saddle',[(*r,.61) for r in seat],5,32)
    lumbar=[(.228,.177,.779,.802),(.317,.223,.726,.898),(.401,.239,.723,.937),
            (.456,.232,.739,.939),(.576,.209,.806,.92),(.63,.171,.846,.901),(.64,.104,.853,.877)]
    fair('saddle',[(*r,.53) for r in lumbar],5,28)
    for s in (-1,1):
        rail('cobalt',[seatline(s,z,.724) for z in sample(seat,4)],.0026,6)
        rail('bead',[seatline(s,z,-.75) for z in sample(seat,4)],.008,6)
        for t in [-.27,.64]:
            pts=[]
            for z in sample(lumbar):
                w,b,h=stations(lumbar,z)
                pts.append((s*w*cos(t)**.53,mix(b,h,.5+.5*math.copysign(abs(sin(t))**.53,t)),z))
            rail('cobalt',pts,.0024,6)
        # Black footwell kick-up and tapered rear graphics.
        def kick(z,t):
            w,y=stations([(.215,.204,.54),(.526,.217,.629),(.77,.298,.641),(1.171,.345,.574)],z)
            return (s*mix(w,.368,t),mix(y,.436,t),z)
        strip('ski',span(.215,1.171,36),kick,s,6)
        strip('ski',span(.215,1.171,36),lambda z,t:(s*mix(.09,abs(kick(z,0)[0]),t),kick(z,0)[1]-.027*(1-t),z),s,4)
        for z in [.215,1.171]:
            panel('cobalt',[kick(z,0),kick(z,1),(s*.09,.434,z),(s*.09,kick(z,0)[1]-.027,z)],s<0)
        strip('bead',span(.244,1.139,32),lambda z,v:
              tuple(Vector(kick(z,.042+.182*v*sin(pi*(z-.244)/.895)))+Vector((0,.004,0))),s,3)
        lettering('ski','ROTAX',lambda u,v:
              tuple(Vector(kick(.909-s*.11*(u-.5),.126-.072*v))+Vector((0,.007,0))),'arialbd',2)
        lettering('red','X',lambda u,v:(s*(.563-.03*v),.547+.03*v,1.24-s*(.136+.041*(u-.5))),'arialbi')
    box('black',(0,.883,-.251),(.239,.054,.197),.018)
    box('mat',(0,.913,-.244),(.187,.019,.138),.008)
    # Steering column, telescoping gaiter, and the handlebar clamp.
    rod('black',(0,.726,-.411),(0,1.05,-.3),.083,24)
    for i in range(6):
        p=Vector((0,.889+.021*i,-.37+.011*i))
        rod('bead',p,p+Vector((0,.015,.008)),.106-i*.004,20)
    rod('bead',(0,.792,-.513),(0,.888,-.556),.094,18)
    # Waterjet inlet tunnel and the steering nozzle mounting boss.
    rod('black',(0,.124,1.475),(0,.105,1.676),.098,24)
    ring('inox',0,.106,1.655,.096,.006,24,6)
    # Recessed boarding mat, inset latches and clipped aft corners.
    apron=[(1.055,.186,.602),(1.158,.315,.597),(1.316,.451,.587),(1.503,.436,.565),(1.577,.357,.551)]
    for s in (-1,1):
        def step(z,u,dy=0):
            w,h=stations(apron,z)
            return (s*w*u,h-.016*u**2+dy,z)
        strip('mat',sample(apron),lambda z,u:step(z,u),s,7)
        strip('ski',sample(apron),lambda z,u:step(z,1,-u*.116),s,2)
        strip('ski',seq(12),lambda t,u:step(1.577,t,-u*.106),s)
        rail('red',[step(z,.97,.002) for z in sample(apron)],.004,6)
        for z in [1.213,1.343]:
            p=Vector(step(z,.688,.006))
            box('black',p,(.06,.009,.038),.004)
            trimline('mat',p+Vector((-.021,.006,0)),p+Vector((.021,.006,0)),.004)
    lettering('black','SEA-DOO',lambda u,v:((u-.5)*.37,.566+.014*v,1.535-.091*v),'ariblk')
    for s in [-1,1]:
        rail('red',[step(1.431,u,.002) for u in seq(14)],.0035,6)
    ring('inox',0,.388,1.584,.031,.007,18,6)
