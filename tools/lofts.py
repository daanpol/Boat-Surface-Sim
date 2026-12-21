"""Photo studies in metre offsets. Evaluated in the fleet exporter namespace."""
from functools import lru_cache

def span(a,b,n):
    return [mix(a,b,u) for u in seq(n)]

def sample(table,n=4):
    return [v for a,b in zip(table,table[1:]) for v in span(a[0],b[0],n)[:-1]]+[table[-1][0]]

def panel(m,pts,flip=False):
    part(m,pts,[tuple(range(len(pts)))[::(-1 if flip else 1)]])

def shellcap(m,pts,flip=False):
    # Concave outline e.g. a tumblehome stern or a bat wing.
    from mathutils.geometry import tessellate_polygon
    verts=[Vector(p) for p in pts]
    if flip:verts.reverse()
    part(m,verts,tessellate_polygon([verts]))

def strip(m,ts,fn,s=1,n=1,smooth=True):
    surface(m,[[fn(t,v) for v in seq(n)] for t in ts],smooth,s<0)

def fair(m,sections,steps=4,n=28,well=None,profile=None):
    """Asymmetric closed section. z, radius, bottom, top, upper exponent."""
    def row(z):
        w,lo,hi,*exponent=stations(sections,z)
        if profile:w,lo,hi=profile(z)
        p=exponent[0] if exponent else .86
        if well:
            a,b,clearance=well
            t=max(0,min(1,1+(z-a)/.19,1+(b-z)/.20))
            hi=mix(hi,clearance,t)
        return [(w*math.copysign(abs(math.cos(a))**p,cos(a)),mix(lo,hi,.5+.5*math.copysign(abs(sin(a))**p,sin(a))),z)
                for a in span(0,tau,n)]
    zs=sample(sections,steps)
    if well:zs=sorted(set(zs+[well[0]-.19,well[0],well[1],well[1]+.2]))
    rows=[row(z) for z in zs]
    surface(m,rows)
    for k in (0,-1):panel(m,rows[k][:-1],k==0)

def globe(m,xyz,scale,n=16):
    x,y,z=xyz;a,b,c=scale
    surface(m,[[(x+a*cos(v)*cos(t),y+b*cos(v)*sin(t),z+c*sin(v)) for t in span(0,tau,n)]
               for v in span(-1.57,1.57,n//2)])

def trimline(m,p,q,w=.01):
    rod(m,p,q,w,8)

def suit(**colours):
    for mat,value in colours.items():
        paint[mat]=('paint',value,.217,.16) if isinstance(value,str) else value

def logo(m,word,x,y,z,w,h,face='arialbd',s=1):
    lettering(m,word,lambda u,v:(x+s*w*(u-.5),y+h*(v-.5),z),face,2)

def sideword(m,word,s,x,y,z,w,h,font='arialbd'):
    lettering(m,word,lambda u,v:(s*x,y+h*(v-.5),z-s*w*(u-.5)),font,2)

def bucket(x,bottom,z,w,h,trim='cream',side='carbon',belt=False):
    # Winged headrest and separate seat shell. Front is -Z.
    box(side,(x,bottom-.085,z),(w*.83,.21,.398),.045)
    box(trim,(x,bottom+.036,z),(w-.041,.122,.462),.051)
    for j in range(4):
        box(trim,(x,bottom+.093,z-.154+j*.085),(w*.67,.038,.087),.018)
    a=[(0,.50,.245),(.17,.518,.265),(.47,.481,.174),(.66,.524,.158),(.83,.347,.082),(1,.291,.063)]
    def back(t,u,d=0):
        width,depth=stations(a,t)
        return (x+w*width*math.sin(1.47*u),bottom+h*t,z+.215+.103*t-depth*(1-cos(u*1.52))+d)
    strip(side,sample(a),lambda t,v:back(t,2*v-1),1,16)
    strip(trim,sample(a),lambda t,v:back(t,2*v-1,-.058),-1,16)
    for t in (0,1):strip(side,span(-1,1,18),lambda u,v:back(t,u,-.058*v))
    for s in (-1,1):
        rail(side,[back(t,s,-.029) for t in sample(a,3)],.032,8)
        rail('welt',[back(t,s*.934,-.066) for t in sample(a,3)],.005,6)
        if belt:
            strip('belt',span(.12,.79,9),lambda t,v:back(t,s*mix(.18,.37,v),-.083),s)
            box('brushed',back(.37,s*.26,-.094),(.067,.041,.016),.003)
    for j in range(5):
        t=.19+j*.105
        rail(trim,[back(t,u,-.057) for u in span(-.49,.49,9)],h*.054,7)
    box(trim,(x,bottom+h*.89,z+.208),(.59*w,h*.24,.127),.044)
    for s in [-1,1]:
        box('shadow',(x+s*w*.196,bottom+h*.715,z+.18),(.099,.035,.092),.012)

def instrument(label,x,y,r,bezel='inox'):
    disc('shadow',x,y,.009,r+.008,.017)
    disc(bezel,x,y,.019,r+.005,.011,40)
    disc('dash',x,y,.026,r,.003)
    ring(bezel,x,y,.028,r,.004,36,6)
    glass(label,x,y,1.93*r,1.93*r,.029)

def lcd(label,x,y,w,h):
    box('brushed',(x,y,.012),(w+.036,h+.038,.032),.014)
    box('shadow',(x,y,.025),(w+.029,h+.031,.021),.009)
    glass(label,x,y,w,h,.036)
    for s in [-1,1]:disc('inox',x+s*(w/2+.006),y-h*.48,.037,.0035,.004,8)

def switches(x,y,n,dx=.045):
    for i in range(n):
        xx=x+dx*(i-(n-1)/2)
        disc('inox',xx,y,.013,.012,.018,12)
        disc('shadow',xx,y,.023,.009,.006,10)
        rod('brushed',(xx,y,.025),(xx,y+.009,.05),.004,8)
        disc('red' if i==0 else 'hide',xx,y+.009,.052,.007,.011,10)

def helm():
    spec={
      'b24':((0,.779,.295),.142,'sport'),
      'aquarama':((0,1.249,-1.194),.192,'ivory'),
      'cat':((0,1.353,.292),.171,'twin'),
      'unlimited':((0,1.029,-2.62),.138,'race'),
      'f1':((0,.806,-1.05),.115,'race'),
      'pwc':((0,.983,-.557),0,'race'),
      'aster':((.31,1.94,-.198),.176,'twin'),
      'sport':((.596,1.19,-.209),.154,'sport'),
      'offshore':((.536,1.367,1.58),.16,'sport')
    }
    pos,r,style=spec[key]
    info['style']='sport' if key=='aquarama' else style
    info['eye']=plan['eye'][:]
    x,y,z=pos
    vintage=style=='ivory'
    piping='ivory' if vintage else 'accent'
    rig('Console',pos,-.16 if vintage else -.7 if key=='pwc' else -.32)
    if key=='pwc':
        box('hide',(0,0,-.045),(.302,.163,.101),.037)
        lcd('race',0,0,.238,.115)
        handlebars()
        return
    if key=='cat':
        box('carbon',(0,-.041,-.137),(2.14,.454,.278),.083)
        box('shadow',(0,-.281,-.092),(.511,.561,.183),.045)
        lcd('motor',0,.017,.441,.265)
        lcd('nav',0,-.218,.219,.113)
        switches(0,-.32,7)
        for s in [-1,1]:
            for dy in [-.05,.065]:
                ring('inox',s*.837,dy,.021,.043,.005,21,6)
                disc('shadow',s*.837,dy,.015,.04,.021)
                for j in range(6):
                    a=j*pi/3
                    trimline('brushed',(s*.837,dy,.031),(s*.837+.039*cos(a),dy+.039*sin(a),.028),.003)
        trimline('inox',(.431,-.101,.074),(.681,-.101,.074),.012)
    elif vintage:
        box('veneer',(0,-.014,-.063),(2.187,.318,.138),.054)
        rail('ivory',[(u,-.157-.101*math.exp(-((u+.32)/.43)**4),.008) for u in span(-1.04,1.04,42)],.01)
        for u,v in [(-.718,'rpmP'),(-.531,'speed'),(-.345,'rpmS'),(-.176,'heading'),(.357,'trim'),(.516,'throttle')]:
            instrument(v,u,.015,.081 if u<-.2 else .057)
        switches(.084,.034,7,.051)
        for u in [.015,.114]:
            disc('gold',u,-.065,.022,.021,.032)
            rod('inox',(u,-.07,.041),(u-.009,-.139,.049),.005)
            ring('gold',u-.009,-.143,.053,.019,.002,16,5)
        logo('inox','Aquarama',.805,.004,.009,.32,.061,'segoesc')
    elif key=='offshore':
        for s in [-1,1]:
            u=.536*(s-1)
            box('hide',(u,-.072,-.092),(.763,.571,.234),.075)
            box('brushed',(u,.016,0),(.684,.388,.032),.015)
            lcd('nav' if s<0 else 'motor',u,-.055,.389,.166)
            for i,k in enumerate(['powerP','rpmP','rpmS','powerS'] if s>0 else ['roll','pitch','heading','speed']):
                instrument(k,u+(i-1.5)*.136,.116,.058,'red')
            switches(u-.269,-.086,3)
    elif key in ('unlimited','f1'):
        box('carbon',(0,-.039,-.068),(.457,.286,.149),.033)
        lcd('race',0,.022,.278,.144)
        switches(0,-.093,5)
        for s,name in [(-1,'rpm'),(1,'speed')]:instrument(name,.185*s,.024,.035)
    elif key=='aster':
        box('hide',(0,-.043,-.104),(1.54,.616,.22),.05)
        for u,k in [(-.394,'nav'),(.239,'motor')]:
            lcd(k,u,.053,.471,.304)
            switches(u,-.178,6,.067)
        instrument('rpm',.618,.048,.067)
    else:
        wide=key=='b24'
        w=1.09 if wide else .791
        box('carbon',(0,-.052,-.072),(w,.401,.161),.052)
        if wide:
            lcd('nav',-.277,.003,.316,.171)
            for u,k in [(-.017,'heading'),(.127,'speed'),(.285,'rpm'),(.432,'trim')]:
                instrument(k,u,.042,.063)
        else:
            lcd('motor',0,.016,.224,.122)
            for s,k in [(-1,'speed'),(1,'rpm')]:instrument(k,s*.201,.014,.068)
        if key=='sport':
            # Starboard switch bank and port audio pad below the two clocks.
            box('shadow',(-.195,-.159,.019),(.318,.131,.018),.008)
            box('dash',(-.261,-.157,.034),(.159,.102,.017),.008)
            box('shadow',(.246,-.143,.019),(.195,.092,.017),.008)
            for u,v in [(-.141,-.126),(-.088,-.126),(-.141,-.164),(-.088,-.164)]:
                disc('inox',u,v,.031,.011,.014,14)
                rod('brushed',(u,v,.033),(u,v+.002,.058),.005,8)
            disc('red',-.141,-.199,.035,.012,.014,16)
        else:switches(.104 if wide else 0,-.103,6)
    wx=plan['eye'][0]
    wy=y-r*1.03
    wz=z+(.246 if key not in ('f1','unlimited') else .151)
    ang=-.35 if not vintage else -.22
    rig('Column',(wx,wy,wz),ang)
    disc('shadow',0,0,-.154,.052,.281,20)
    for i in range(5):
        disc('brushed' if i==0 else 'hide',0,0,-.068-i*.018,.061,.013,24)
    rig('Steering',(wx,wy,wz),ang)
    rim='ivory' if vintage else 'hide'
    ring(rim,0,0,0,r,.106*r,56,9)
    ring('inox' if vintage else 'thread',0,0,.037*r,.906*r,.009*r,48,5)
    ring(piping,0,0,0,r,.11*r,5,10,pi*.473,pi*.054)
    disc('brushed',0,0,-.031,r*.414,.055,36)
    disc('shadow',0,0,-.002,r*.371,.02,36)
    disc('gold' if vintage else 'inox',0,0,.008,r*.221,.009,36)
    disc('veneer' if vintage else 'dash',0,0,.014,r*.19,.007,28)
    for j in range(6):
        a=j*tau/6
        disc('inox',r*.291*cos(a),r*.291*sin(a),.011,.0046,.007,6)
    for a in [.098*pi,.902*pi,-pi/2]:
        ca,sa=cos(a),sin(a)
        box('inox' if vintage else 'brushed',(r*.624*ca,r*.624*sa,-.014),(r*.635,r*.203,.018),0,a)
        if vintage:
            for i in range(3):
                d=r*(.48+i*.137)
                disc('shadow',ca*d,sa*d,-.004,.008,.003,12)
        else:
            box('carbon',(r*.65*ca,r*.65*sa,-.001),(r*.602,r*.161,.012),0,a)
    if not vintage:
        for s in [-1,1]:
            box('hide',(s*.713*r,.197*r,.004),(.309*r,.523*r,.159*r),.011)
            for j in range(3):
                disc(['red','inox','accent'][j],s*.707*r,(j*.15+.063)*r,.022,.059*r,.016,16)
    # Marina quadrant, with a pivot on the control shaft.
    tx,ty,tz={
        'cat':(0,.957,.684),'aquarama':(-.081,.957,-.816),'aster':(.978,1.576,.085),
        'b24':(0,.537,.689),'unlimited':(.209,.723,-2.46),'f1':(.198,.52,-.877),
        'offshore':(.102,1.041,2.079),'sport':(.997,.895,.076)
    }[key]
    count=1 if key in ('sport','unlimited','f1','b24') else 2
    rig('Gate',(tx,ty,tz))
    box('carbon',(0,-.139,0),(.143 if count==1 else .22,.282,.431),.052)
    box('shadow',(0,-.035,-.086),(.075*count,.134,.303),.022)
    box('brushed',(0,.017,-.022),(.071*count,.035,.192),.013)
    for s in range(count):
        u=(s-(count-1)*.5)*.064
        box('shadow',(u,.034,0),(.026,.005,.144))
    rig('Throttle',(tx,ty,tz))
    for s in range(count):
        u=(s-(count-1)*.5)*.064
        rod('inox',(u,0,0),(u,.166,.035),.011,12)
        box('ivory' if vintage else 'hide',(u,.17,.039),(.057,.054,.084),.014)
        box('accent' if s==0 else 'red',(u,.197,.038),(.032,.004,.046),.001)

def handlebars():
    rig('Steering',(0,1.034,-.316),0)
    for s in [-1,1]:
        rod('inox',(0,0,0),(.217*s,.045,.029),.019,16)
        p,q=Vector((.214*s,.045,.029)),Vector((.397*s,.045,.094))
        rod('shadow',p,q,.032,20)
        for i in range(13):
            t=i/14
            rod('accent' if i==0 else 'hide',p.lerp(q,t),p.lerp(q,t+.038),.033,16)
        box('carbon',(.186*s,.04,.031),(.106,.092,.098),.016)
        # Two-piece switch pods and ribbed end caps follow the steering pivot.
        box('mat',(.184*s,.057,.043),(.111,.063,.087),.019)
        box('bead',(.181*s,.044,.089),(.082,.068,.018),.007)
        for i in [-1,1]:
            disc('red' if s<0 and i==1 else 'shadow',.182*s,.044+i*.015,.102,.013,.012,16)
            trimline('white',(.176*s,.044+i*.015,.109),(.188*s,.044+i*.015,.109),.0014)
        rod('black',q,q+Vector((s*.014,0,.005)),.036,20)
        if s<0:rail('black',[(s*.217,.026,-.003),(s*.261,-.002,-.054),(s*.341,-.012,-.027)],.009,10)
    box('hide',(0,.015,.019),(.273,.112,.116),.023)
    box('mat',(0,.038,.023),(.224,.088,.145),.024)
    rail('red',[(x,.054-.025*(x/.102)**4,.094) for x in span(-.102,.102,14)],.003)
    disc('shadow',0,.015,.095,.028,.012,22)
    rig('Throttle',(.227,1.058,-.304))
    rod('brushed',(0,0,0),(.025,-.03,-.051),.009)
    rod('shadow',(.025,-.03,-.051),(.14,-.024,-.018),.012)
