"""Run in a separate background Blender to model the fleet.
The scene is in metres, Z up, bow along +Y. The simulator is Y up, bow -Z.
Parts are modelled in local helm coordinates and parented at real pivots.
"""
from pathlib import Path
from math import sin, cos, pi, tau
from collections import defaultdict
import bpy, json, gzip, struct
import numpy as np
from mathutils import Vector, Matrix
import math

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'models'
# Fresh construction dimensions. No source geometry, offsets or mesh import.
# length / beam, eye, triangle reserve for the game's interchangeable drives and foils
designs = [
 ('aster','Windy 39 Camira',11.99,3.69,(.591,2.454,.667),16576,0,'ecece7','f9f8ef'),
 ('warpath','Apache 41 Warpath',12.5,2.49,(0,2.278,2.739),16576,0,'0c285c','ffce98'),
 ('aquarama','Riva Aquarama Special',8.78,2.60,(-.531,1.794,-.518),9148,0,'7e2914','fcf3df'),
 ('sport','Sea Ray SPX 190 OB',5.944,2.54,(.596,1.725,.454),11214,0,'15293c','fffdf3'),
 ('offshore','Cigarette 42X',12.65,2.44,(.536,1.886,2.434),16576,0,'fffaf1','fcf8f2'),
 ('cat','MTI 340X',10.3632,3.048,(-.489,1.803,1.157),22428,0,'445769','cdd6df'),
 ('unlimited','U-11 Miss FLAV-R-PAC',9.2,4.35,(0,1.363,-2.006),10528,8542,'0d8cdc','f5f8fc'),
 ('f1','Team Vietnam DAC 1',5.2,2.2,(0,1.092,-.544),11214,0,'d71220','ee1a21'),
 ('pwc','Sea-Doo RXP-X 325',3.318,1.25,(0,1.611,.168),5224,0,'069fe4','0899eb'),
 ('b24','Mannerfelt B24 V-13',7.30,2.54,(.28,1.205,1.124),8288,0,'eae9e5','ffffff')]
plans={k:dict(name=name,length=l,beam=w,eye=list(e),drive=d,extras=a,base=b,top=t)
       for k,name,l,w,e,d,a,b,t in designs}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
B = Matrix.Rotation(pi/2,4,'X')
identity = Matrix.Identity(4)
paint = {
 'inox':('chrome','cedae0',.18,.83), 'brushed':('alloy','9ca9b0',.34,.64),
 'shadow':('rubber','101820',.62,.02), 'hide':('leather','222a34',.53,.08),
 'ivory':('paint','fff0cd',.24,.07), 'gold':('alloy','d7ac66',.27,.64),
 'veneer':('mahogany','802e13',.22,.04), 'carbon':('carbon','26313b',.36,.29),
 'red':('paint','cc3022',.26,.08), 'thread':('leather','d1c5aa',.52,.04),
 'dash':('paint','101922',.18,.18), 'accent':('paint','55c6c1',.22,.23)
}
accent = dict(aster='28343d',aquarama='68cbcb',sport='808a93',offshore='b01a26',
              f1='ffe121',cat='28323e',unlimited='122947',warpath='f49f44',pwc='18262e',b24='e22711')

def linear(hexcode):
    return [((int(hexcode[k:k+2],16)/255+.055)/1.055)**2.4 for k in (0,2,4)]

def material(label, rgb, rough, metal, alpha=1):
    m=bpy.data.materials.new(name=label)
    m.diffuse_color=(*rgb,alpha)
    m.roughness=rough
    m.metallic=metal
    m.use_nodes=True
    values=m.node_tree.nodes.get('Principled BSDF').inputs
    for name,val in [('Base Color',(*rgb,1)),('Alpha',alpha),('Metallic',metal),('Roughness',rough)]:
        values[name].default_value=val
    return m

def varnish(material,colour,tag):
    """Object-space grain remains continuous through the lofted faces."""
    tree=material.node_tree
    def node(kind,x,y):
        item=tree.nodes.new(kind)
        item.location=(x,y)
        return item
    local=node('ShaderNodeTexCoord',-1050,50)
    stretch=node('ShaderNodeVectorMath',-840,50)
    stretch.operation='MULTIPLY'
    stretch.inputs[1].default_value=(2.7,66,79) if tag=='veneer' else (58,2.4,78)
    tree.links.new(local.outputs['Object'],stretch.inputs[0])
    noise=node('ShaderNodeTexNoise',-625,50)
    for name,val in [('Scale',1.0),('Detail',4.3),('Roughness',.619),('Distortion',.32)]:
        noise.inputs[name].default_value=val
    tree.links.new(stretch.outputs[0],noise.inputs['Vector'])
    grade=node('ShaderNodeValToRGB',-369,80)
    grad=grade.color_ramp
    grad.elements[0].position=.218
    grad.elements[1].position=.797
    grad.elements[0].color=(*[c*.36 for c in colour],1)
    grad.elements[1].color=(*[c*1.53 for c in colour],1)
    grad.elements.new(.447).color=(*[c*.801 for c in colour],1)
    tree.links.new(noise.outputs['Fac'],grade.inputs[0])
    tree.links.new(grade.outputs[0],tree.nodes.get('Principled BSDF').inputs['Base Color'])

def rig(name, pos=(0,0,0), tilt=0, yaw=0):
    global frame, transform
    frame=name
    transform=identity
    o=bpy.data.objects.new(name,None)
    o.empty_display_size=.055
    collection.objects.link(o)
    o.parent=root
    o.matrix_local=B @ Matrix.Translation(pos) @ Matrix.Rotation(yaw,4,'Y') @ Matrix.Rotation(tilt,4,'X') @ B.inverted()
    nodes[name]=o
    info['pivots'][name]=[list(pos),tilt,yaw]

def mount(pos,tilt=0):
    global transform
    transform=Matrix.Translation(pos) @ Matrix.Rotation(tilt,4,'X')

def create(name,vs,fs,mat,parent,normals=None,rounding=0,smooth=False):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vs,[],fs)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    collection.objects.link(obj)
    obj.parent=parent
    mesh.materials.append(mat)
    if normals is not None or smooth:
        mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
    if normals is not None:
        mesh.normals_split_custom_set(normals.tolist())
    if rounding:
        bevel=obj.modifiers.new('Machined edges','BEVEL')
        bevel.width=rounding
        bevel.segments=2
        bevel.harden_normals=True
        bevel.limit_method='ANGLE'
    return obj

def part(mat,pts,faces,r=0,smooth=False):
    v,f=batches[frame,mat,r,smooth]
    k=len(v)
    matrix=B @ transform
    v.extend(tuple(matrix @ Vector(p)) for p in pts)
    f.extend(tuple(i+k for i in face) for face in faces)

def box(mat,p,sz,bevel=0,angle=0):
    vs=[]
    R=Matrix.Rotation(angle,3,'Z')
    for s in (-1,1):
        for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]:
            vs.append(Vector(p)+R @ Vector((sz[0]*a/2,sz[1]*b/2,sz[2]*s/2)))
    part(mat,vs,[(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)],bevel)

def rod(mat,p,q,r,n=10):
    a,b=Vector(p),Vector(q)
    axis=(b-a).normalized()
    x=axis.orthogonal().normalized()
    y=axis.cross(x)
    vs=[v+r*(x*cos(tau*i/n)+y*sin(tau*i/n)) for v in (a,b) for i in range(n)]
    part(mat,vs,[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(reversed(range(n))),tuple(range(n,2*n))])

def disc(m,x,y,z,r,h,n=32):
    rod(m,(x,y,z-h/2),(x,y,z+h/2),r,n)

def ring(m,x,y,z,r,t,n=48,k=8,start=0,sweep=tau):
    vs=[];fs=[]
    closed=sweep==tau
    for i in range(n+(not closed)):
        a=start+sweep*i/n
        for j in range(k):
            b=tau*j/k
            vs.append((x+(r+t*cos(b))*cos(a),y+(r+t*cos(b))*sin(a),z+t*sin(b)))
    for i in range(n):
        for j in range(k):
            u=(i+1 if not closed else (i+1)%n)*k
            h=(j+1)%k
            fs.append((i*k+j,u+j,u+h,i*k+h))
    part(m,vs,fs,smooth=True)


def mix(a,b,t):
    return a+(b-a)*t

def seq(n):
    return [i/n for i in range(n+1)]

def surface(mat,rows,smooth=True,reverse=False):
    w=len(rows[0])
    faces=[]
    for i in range(len(rows)-1):
        for j in range(w-1):
            k=i*w+j
            face=(k,k+1,k+w+1,k+w)
            faces.append(face[::-1] if reverse else face)
    part(mat,[p for row in rows for p in row],faces,smooth=smooth)

def rail(m,points,r,n=8):
    pts=[Vector(p) for p in points]
    rows=[]
    for i,p in enumerate(pts):
        tangent=(pts[min(len(pts)-1,i+1)]-pts[max(i-1,0)]).normalized()
        if i==0: u=tangent.orthogonal().normalized()
        v=tangent.cross(u).normalized()
        u=v.cross(tangent).normalized()
        rows.append([p+r*(u*cos(tau*t)+v*sin(tau*t)) for t in seq(n)])
    surface(m,rows)

def stud(m,p,r=.018,h=.012):
    x,y,z=p
    rod(m,(x,y-.003,z),(x,y+h,z),r,16)

def cleat(x,y,z,s=1):
    box('inox',(x,y+.01*s,z),(.066*s,.021*s,.194*s),.009*s)
    for sign in (-1,1):
        rod('inox',(x,y,z+sign*.044*s),(x,y+.057*s,z+sign*.06*s),.014*s)
    box('inox',(x,y+.055*s,z),(.036*s,.025*s,.252*s),.012*s)

def filler(x,y,z,r):
    for mat,k,h in [('shadow',1,0),('inox',.92,.005),('brushed',.74,.01)]:
        stud(mat,(x,y+h,z),r*k,.006)
    box('shadow',(x,y+.017,z),(r,.003,.008))
    for j in range(4):
        a=tau*(j+.5)/4
        stud('shadow',(x+r*.82*cos(a),y+.011,z+r*.82*sin(a)),.002,.001)

def cushion(p,w,d,h,colour='cream',piped=True,pleats=6):
    x,y,z=p
    box(colour,p,(w,h,d),min(h*.43,w*.088,d*.116))
    for j in range(pleats):
        q=(j+.5)/pleats-.5
        box(colour,(x+q*w*.87,y+h*.456,z),(.85*w/pleats,.037,d*.86),.015)
    if piped:
        for s in (-1,1):
            rail('welt',[(x+s*w*.452,y+h*.25,z+d*(t-.5)*.81) for t in seq(2)],.004,6)

def chair(x,floor,z,w,tall=False):
    # Sculpted wraparound seat with quilted insert and a moulded outer shell.
    back=.626 if key=='b24' else .78 if tall else .536
    seat=floor+.238
    box('carbon',(x,floor+.09,z),(w*.76,.30,.454),.061)
    cushion((x,seat,z),w,.478,.139,'cream',True,6)
    def row(t,a,off=0):
        width=.53*w*(1-.18*t**3)+off
        return (x+width*sin(a),seat+t*back,
                z+.053+.127*t+(.246+off)*cos(a)-.10*(1-cos(a))*(1-t))
    for lo,hi,c in [(0,.76,'base'),(.76,.815,'accent'),(.815,1,'base')]:
        surface(c,[[row(mix(lo,hi,t),pi*(a-.5)) for a in seq(20)] for t in seq(4)])
    for sign in [-1,1]:
        pts=[row(t,sign*1.551) for t in seq(8)]
        rail('cream',pts,.052)
        rail('welt',[(p[0],p[1],p[2]-.051) for p in pts],.004,6)
    rail('cream',[row(1,pi*(a-.5)) for a in seq(20)],.045)
    box('cream',(x,seat+back*.52,z+.204),(w*.868,back,.156),.072,-.002)
    for j in range(6):
        box('cream',(x+w*(j-2.5)*.122,seat+back*.5,z+.119),(w*.119,back*.76,.051),.021)
    if tall:
        box('base',(x,seat+back+.075,z+.28),(w*.65,.22,.215),.064)
        box('cream',(x,seat+back+.074,z+.195),(w*.61,.211,.113),.052)
        for s in (-1,1):
            box('shadow',(x+s*w*.2,seat+back*.808,z+.083),(.096,.042,.032),.011)

def hatch(p,w,d):
    x,y,z=p
    box('shadow',p,(w,.031,d),.014)
    box('inox',(x,y+.016,z),(w-.022,.022,d-.022),.009)
    box('smoke',(x,y+.028,z),(w-.05,.012,d-.054),.004)
    for s in (-1,1):
        box('inox',(x+w*s*.34,y+.041,z-d*.436),(.071,.021,.063),.008)
        box('shadow',(x+w*s*.306,y+.045,z+d*.33),(.025,.025,.079),.006)

def well(front,rear,w,floor,top):
    # Teak sole, side cards, recesses, hand rails and speaker grills.
    mid=(front+rear)/2
    box('shadow',(0,floor-.036,mid),(w*2,.062,rear-front))
    planks=round(w*2/.108)
    for i in range(planks):
        box('teak' if i%3 else 'honey',(-w+(i+.5)*w*2/planks,floor,mid),
            (w*2/planks-.006,.019,rear-front))
    for z in [front,rear]:
        box('base',(0,(top+floor)/2,z),(w*2+.064,top-floor,.07),.016)
    for s in [-1,1]:
        box('top',(s*w,(top+floor)/2,mid),(.102,top-floor,rear-front),.024)
        box('cream',(s*(w-.053),top-.109,mid),(.088,.185,rear-front-.084),.044)
        box('welt',(s*(w-.099),top-.147,mid),(.006,.017,rear-front-.196))
        rail('inox',[(s*(w-u),top-.283,mid+v) for u,v in [(.05,-.38),(.12,-.33),(.12,.33),(.05,.38)]],.016)
        if top-floor>.43:
            for m,u,r in [('inox',.067,.095),('shadow',.076,.079)]:
                rod(m,(s*(w-.042),floor+.152,rear-.349),(s*(w-u),floor+.152,rear-.349),r,22)
            for i in range(-3,4):
                rod('brushed',(s*(w-.077),floor+.152+i*.016,rear-.404),
                    (s*(w-.077),floor+.152+i*.016,rear-.294),.004,6)

def windscreen(z,h,w,rise,rake,side_length,open_top=False):
    def at(a,t):
        u=abs(a)
        return (w*(1-.075*t)*sin(a*1.52),h+t*rise-.091*u*u,
                z+rake*t+.64*w*(1-cos(1.47*a)))
    for s in [-1,1]:
        gap=.207 if key=='sport' else 0
        surface('glass',[[at(s*mix(gap,1,u),t) for u in seq(32)] for t in seq(4)])
        if gap:rod('inox',at(s*gap,0),at(s*gap,1),.018)
        for t in [0,1]:
            rail('inox' if key in ['aquarama','sport'] else 'shadow',[at(s*mix(gap,1,u),t) for u in seq(32)],.018 if t else .024)
        for a in ([1] if key=='aquarama' else [1,.75]):
            rod('inox' if key=='aquarama' else 'shadow',at(s*a,0),at(s*a,1),.015)
        p,q=at(s,0),at(s,1)
        end=(s*(w+.025),h-.075,p[2]+side_length)
        surface('glass',[[p,q],[end,(end[0],end[1]+.034,end[2])]])
        rail('inox',[q,end,p],.014)
        if w>1.3 and not open_top:
            a=at(s*.37,.045)
            b=at(s*.24,.49)
            rod('shadow',a,b,.009)
            rail('shadow',[at(s*.24+.21*(t-.5),.265+.42*t) for t in seq(10)],.011)
    if not open_top or key=='aquarama': rod('inox',at(0,0),at(0,1),.013)

def canopy(z0,z1,h,high,w):
    # Swept glazed roof, laminated edge strip and exposed roll hoop.
    def pt(t,a,extra=0):
        b=sin(pi*t)**.62
        return ((w*(.65+.35*b)+extra)*sin(a),h+((high-h)*b+extra)*cos(a),mix(z0,z1,t))
    for lo,hi,m in [(0,.1,'base'),(.1,.59,'glass'),(.59,.98,'top'),(.98,1,'carbon')]:
        surface(m,[[pt(mix(lo,hi,t),pi*(u-.5)) for u in seq(32)] for t in seq(14)],reverse=True)
    for t in [.10,.59,.63,.94]:
        rail('carbon',[pt(t,pi*(u-.5),.006) for u in seq(27)],.016)
    for s in [-1,1]:
        for a,m in [(1.48,'base'),(1.553,'shadow'),(.29,'accent')]:
            rail(m,[pt(t,s*a,.007) for t in seq(25)],.016 if a>1 else .009)
        for t in [.19,.32,.45,.58,.71,.84]:
            stud('inox',pt(t,s*1.529,.01),.009,.013)
        p=pt(.42,s*1.338)
        q=(s*(w+.163),h+.178,p[2]+.051)
        rod('carbon',p,q,.015)
        box('base',q,(.183,.093,.119),.045)
        box('inox',(q[0],q[1],q[2]+.058),(.157,.071,.016),.007)

def exhaust(x,y,z,r):
    for m,d,t in [('shadow',.031,1.16),('inox',.137,1),('shadow',.145,.864)]:
        rod(m,(x,y,z-.025),(x,y,z+d),r*t,24)
    ring('inox',x,y,z+.145,r*.923,r*.065,24,6)

def vent(x,y,z,w,d,n):
    box('shadow',(x,y,z),(w,.036,d),.012)
    for i in range(n):
        box('brushed',(x,y+.021,z+((i+.5)/n-.5)*d),(w*.945,.023,d/n*.406),.006)

def sign_digit(text,x,y,z,height,sign):
    # Individual raised racing numerals on vertical flanks.
    segments=[(.5,1,1,0), (1,.75,0,.5), (1,.25,0,.5),(.5,0,1,0),
              (0,.25,0,.5),(0,.75,0,.5),(.5,.5,1,0)]
    for i,d in enumerate(text):
        for j in ['012345','12','01643','01623','5612','05623','054632','012','0123456','012356'][int(d)]:
            a,b,c,e=segments[int(j)]
            box('white',(sign*x,y+(b-.5)*height,z+sign*(i+a-.5*len(text)+(i-.5)*.32)*height*.65),
                (.008,(e+.136)*height,(c*.65+.136)*height))

# Artwork is in hull coordinates so that it follows the sheer and the topside flare.
type_cache={}
def lettering(mat,caption,point,font='ariblk',detail=3):
    key=(caption,font,detail)
    if key not in type_cache:
        curve=bpy.data.curves.new('Pattern','FONT')
        path=Path('C:/Windows/Fonts',font+'.ttf')
        if path.exists():curve.font=bpy.data.fonts.load(str(path),check_existing=True)
        curve.body=caption
        curve.resolution_u=detail
        obj=bpy.data.objects.new('Pattern',curve)
        collection.objects.link(obj)
        bpy.context.view_layer.update()
        mesh=obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        mesh.calc_loop_triangles()
        xy=np.array([(p.co.x,p.co.y) for p in mesh.vertices])
        type_cache[key]=((xy-xy.min(0))/(xy.max(0)-xy.min(0)),[tuple(f.vertices) for f in mesh.loop_triangles])
        bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.curves.remove(curve)
    xy,faces=type_cache[key]
    part(mat,[point(u,v) for u,v in xy],faces)

def oval(mat,point,n=32):
    part(mat,[point(.5,.5)]+[point(.5+.5*cos(tau*t),.5+.5*sin(tau*t)) for t in seq(n)],
         [(0,i+1,i+2) for i in range(n)])

def pinstripe(mat,point,n=22):
    surface(mat,[[point(u,v) for v in (0,1)] for u in seq(n)],False)

def stations(table,t):
    # Shape preserving cubic Hermite interpolation for offsets measured at irregular stations.
    i=next((k-1 for k,r in enumerate(table) if r[0]>t),len(table)-2)
    i=max(0,i)
    a,b=table[i:i+2]
    h=b[0]-a[0]
    u=min(1,max(0,(t-a[0])/h))
    def slope(k,j):
        return (table[k+1][j]-table[k][j])/(table[k+1][0]-table[k][0])
    def tangent(k,j):
        if k==0 or k==len(table)-1:return slope(min(k,len(table)-2),j)
        m,n=slope(k-1,j),slope(k,j)
        return 2*m*n/(m+n) if m*n>0 else 0
    return tuple(mix(a[j],b[j],u*u*(3-2*u))+h*u*(1-u)*((1-u)*tangent(i,j)-u*tangent(i+1,j)) for j in range(1,len(a)))

def bow_lights(position):
    x,y,z=position
    for s,m in [(-1,'portLamp'),(1,'starboardLamp')]:
        paint[m]=('glass','fc3115' if s<0 else '17e36e',.224,.1)
        stud('inox',(s*x,y,z),.039,.018)
        stud(m,(s*x,y+.014,z),.033,.021)

def warpath():
    # 1984 Apache 41, no. 69. Station zero at the stem head. The immersed
    # forefoot trails the deck by 8% LOA. The after chine runs straight.
    paint.update({'umber':('paint','a36432',.27,.1),'sand':('paint','f0bb7a',.26,.09),
        'warred':('paint','b91020',.2,.12),'leaf':('paint','17846d',.29,.1),
        'blue':('leather','0864b6',.47,.05),'tan':('leather','d69b4c',.48,.01),
        'scarlet':('paint','eb3030',.26,.06),'ink':('paint','101122',.32,.08)})
    # t, half breadth, rub rail, chine, keel, coachwork
    offsets=[(0,.026,1.71,1.49,1.43,1.734),(.045,.371,1.71,1.13,1.033,1.734),
        (.117,.696,1.704,.929,.622,1.728),(.21,.954,1.686,.743,.296,1.713),
        (.32,1.132,1.642,.622,.095,1.674),(.47,1.224,1.548,.536,.012,1.628),
        (.523,1.237,1.5,.524,0,1.725),(.603,1.245,1.484,.515,0,1.824),
        (.682,1.241,1.36,.512,0,1.876),(.735,1.236,1.313,.511,0,1.68),
        (.792,1.225,1.266,.511,0,1.651),(.836,1.219,1.233,.511,0,1.695),
        (.933,1.193,1.16,.511,0,1.662),(.956,1.186,1.145,.511,0,1.542),
        (1,1.166,1.117,.511,0,1.177)]
    dims=loft_line(offsets,(.31,.51),stations)
    def side(t,f,s,d=0):
        w,h,c,k,p=dims(t)
        return (s*(w*(.924+f*.076)+d),mix(c,h,f),12.5*(t-.5)+.545*(1-f)*(1-t)**10)
    def deck(t,u,dh=0):
        w,h,c,k,p=dims(t)
        return (u*w*.917,p+.049*(1-u*u)+dh,12.5*(t-.5))
    def bottom(t,u,s):
        w,h,c,k,p=dims(t)
        return (s*w*.924*u,mix(k+.253*(1-max(0,1-t/.48)**2),c,u)+.021*sin(pi*u),12.5*(t-.5)+(.815-.27*u)*(1-t)**10)
    ts=sorted(set([round(t,6) for t in seq(72)]+[a[0] for a in offsets]))
    bow_checks[key]=bow_sections(dict(sheer=[side(t,1,1) for t in ts],
                                      bottom=[bottom(t,0,1) for t in ts]),plan['length'])
    for s in (-1,1):
        surface('sand',[[bottom(t,u,s) for u in seq(5)] for t in ts],reverse=s<0)
        surface('base',[[side(t,u,s) for u in seq(3)] for t in ts],reverse=s<0)
        surface('top',[[side(t,1,s),deck(t,s)] for t in ts],reverse=s<0)
        for u in [.31,.59,.854]:
            rows=[]
            for t in ts:
                if t<.064+(1-u)*.13:continue
                x,y,z=bottom(t,u,s)
                rows.append([bottom(t,u-.049,s),(x,y-.032,z),(x+s*.021,y-.032,z),(x+s*.030,y+.019,z)])
            surface('sand',rows,False,s<0)
        rail('shadow',[side(t,1,s,.004) for t in ts],.029,7)
        rail('brushed',[side(t,.998,s,.028) for t in ts],.012,5)
        for lo,hi in [(0,.603),(.792,1)]:
            series=[t for t in ts if lo<=t<=hi]
            surface('top',[[deck(t,u*s) for u in seq(7)] for t in series],reverse=s>0)
        surface('top',[[deck(t,s),deck(t,s*.936)] for t in ts if .603<=t<=.792],reverse=s<0)
        # Paired rope lines interrupted by two half round cutouts at the bow.
        for top in [0,1]:
            for n in range(2):
                def rope(u,v):
                    t=.056+.936*u
                    f=.046+.061*n+.033*v+.444*max(0,1-t/.24)**1.37+.243*math.sqrt(max(0,1-((t-.186)/.017)**2))
                    return side(t,1-f if top else f,s,.007)
                pinstripe('sand',rope,138)
        def panel(u,v):
            return side(.305+.1*(u-.5)-.014*(v-.5),v,s,.01 if m=='ink' else .016)
        for m,size in [('ink',.495),('white',.442)]:
            pinstripe(m,lambda u,v:panel(.5+size*(2*u-1),.5+size*(2*v-1)),12)
        lettering('ink','69',lambda u,v:side(.305-s*(u-.5)*.069-.014*(v-.5),.18+.64*v,s,.031),'ariblk',6)
        oval('warred',lambda u,v:side(.408+.125*(u-.5),.08+.84*v,s,.009))
        oval('ink',lambda u,v:side(.407+.121*(u-.5),.165+.59*v,s,.014))
        lettering('ivory','Team',lambda u,v:side(.407-s*(u-.5)*.068-.004*v,.52+v*.176,s,.023),'georgiaz',2)
        lettering('white','APACHE',lambda u,v:side(.407-s*(u-.5)*.103,.308+v*.182,s,.023),'ariblk',2)
        for i,ch in enumerate('WARPATH'):
            a=[0,.185,.326,.471,.604,.739,.871,1]
            for m,d,fat in [('ink',.008,1.117),('warred',.013,1.079),('sand',.018,1.),('scarlet',.022,.88)]:
                lettering(m,ch,lambda u,v:side(.662-s*(mix(a[i],a[i+1],.5+(u-.5)*.93*fat)-.5)*.375+.009*(v-.5),.5+(v-.5)*.539*fat,s,d),'georgiab',4)
        for m,d,r in [('sand',.01,.50),('warred',.014,.44),('ink',.018,.386),('sand',.022,.33),('warred',.026,.256)]:
            oval(m,lambda u,v:side(.925+.107*r*(2*u-1),.5+r*(2*v-1),s,d))
        for a in seq(12)[:-1]:
            oval('ink',lambda u,v:side(.925+.031*cos(tau*a)+.005*(u-.5),.5+.293*sin(tau*a)+.079*(v-.5),s,.029),7)
        def roof(t,f,d=0):
            p,q=side(t,1,s),deck(t,s)
            return tuple(mix(a,b,f) for a,b in zip(p,q)) if not d else (mix(p[0],q[0],f)+s*d,mix(p[1],q[1],f),p[2])
        lettering('warred','APACHE',lambda u,v:roof(.865-s*.118*(u-.5),.274+v*.448,.009),'georgiab',3)
        for i in range(6):
            for j in range(4):
                pinstripe('ivory' if (i+j)%2 else 'ink',lambda u,v:side(.127+.006*(i+u),.461+.064*(v+j)+.024*sin(i+u),s,.012),1)
        for word,z,wd in [('World',.54,.034),('Champion',.435,.056),('1984',.318,.023)]:
            lettering('ivory' if z<.4 else 'accent',word,lambda u,v:side(.148-s*wd*(u-.5),z+.095*v,s,.021),'georgiaz',2)
        for i in range(9):
            oval('ivory' if i%2 else 'ink',lambda u,v:side(.925+s*(.005*v-.024+.0049*i),.55-.186*v+.128*sin(i*.36)+.039*u,s,.032),10)
        oval('umber',lambda u,v:side(.925+.019*(u-.5),.343+.25*v,s,.036),16)
        lettering('ink','APACHE',lambda u,v:side(.925-s*(u-.5)*.039,.685+.108*v,s,.04),'ariblk',2)
        filler(s*1.14,1.558,3.519,.066)
    light_t=(6.25-5.988)/12.5
    bow_lights(deck(light_t,.038/(dims(light_t)[0]*.917)))
    # Stem and cut-down transom
    surface('base',[[side(t,f,s) for f in (0,1)] for t in [0] for s in [1,-1]])
    surface('sand',[[bottom(0,u,s) for u in seq(5)] for s in [1,-1]])
    for s in [-1,1]:
        surface('top',[[bottom(1,u,s),deck(1,u*s)] for u in seq(8)],False,s<0)
        surface('top',[[side(1,0,s),side(1,1,s)],[deck(1,s),deck(1,s,0)]],False)
        for x in [.645,.918]:exhaust(x*s,.925,6.248,.092)
        box('brushed',(.882*s,.435,6.49),(.351,.026,.495),.01)
        rod('inox',(.89*s,.82,6.255),(.89*s,.453,6.579),.031)
    # Deck signwriting, race plate, sunset and palm leaves
    for m,lo,hi,d in [('ink',.24,.334,.005),('white',.244,.33,.011)]:
        surface(m,[[deck(mix(lo,hi,t),.716*(2*u-1),d) for u in seq(12)] for t in seq(7)],reverse=True)
    lettering('ink','69',lambda u,v:deck(.318-.062*v,(u-.5)*1.12,.021),'ariblk',5)
    oval('warred',lambda u,v:deck(.422+.057*(u-.5),.993*(v-.5),.021))
    for s in [-1,1]:
        pinstripe('umber',lambda u,v:deck(.39+.059*u,s*(.63+.028*sin(u*pi)+.041*v),.009))
        for a in range(7):
            phi=.8*a-.68
            pinstripe('leaf',lambda u,v:deck(.445+.024*u*cos(phi)-.012*u*u,s*(.61+.28*u*sin(phi)+.066*v*sin(pi*u)),.013),9)
    for z,word,width,sz in [(.503,'APACHE',1.73,.024),(.533,'Factory',.914,.013),(.554,'Racing Team',1.298,.019)]:
        lettering('warred',word,lambda u,v:deck(z+sz*(1-v),(u-.5)*width,.013),'georgiab' if z>.55 else 'georgiaz',3)
    rail('inox',[deck(t,0,.026) for t in ts if t<=.523],.013)
    for t in (.054,.208,.31,.491):
        x,y,z=deck(t,0,.021)
        box('brushed',(x,y,z),(.078,.023,.108),.009)
    for s in (-1,1):
        x,y,z=deck(.069,.598*s,.01)
        cleat(x,y,z,.537)
    stud('inox',deck(.021,0,.008),.053,.047)
    # Blue wind lip. The instrument shelf runs across the full width.
    def lip(u,f):
        return (1.149*u,1.81+.27*f+.064*(1-u*u),.909+.333*u*u+.151*f)
    surface('blue',[[lip(u*2-1,v) for u in seq(32)] for v in seq(3)])
    rail('ink',[lip(2*u-1,1) for u in seq(24)],.013)
    box('hide',(0,.611,2.638),(2.038,.052,1.945),.02)
    box('blue',(0,1.331,3.704),(2.17,.736,.246),.104)
    for x in [-.552,.552]:
        for m,a,b,h in [('tan',.423,.111,1.709),('shadow',.359,.085,1.714)]:
            oval(m,lambda u,v:(x+(u-.5)*2*a,h,3.435+(v-.5)*2*b),32)
    for s in [-1,1]:
        box('hide',(1.066*s,1.073,2.44),(.115,.942,2.194),.028)
        box('blue',(1.038*s,1.55,2.907),(.168,.298,1.107),.075)
        box('blue',(.321*s,1.544,2.883),(.149,.314,1.041),.073)
    for x in [-.644,0,.644]:
        rows=[]
        for i in range(43):
            a=pi*i/42
            v=1-abs(cos(7*a))
            xx=cos(a)*.281
            z=2.803+.269*sin(a)
            rows.append([(x+xx*1.23,1.652,z+.18),(x+xx*1.119,1.699,z+.065),
                         (x+xx,1.654,z),(x+xx*(.92-.034*v),1.635,z-.017*v),
                         (x+xx*(.92-.034*v),1.246,z-.02*v),(x+xx,1.21,z)])
        for k,m in [(0,'blue'),(1,'blue'),(2,'tan'),(3,'tan'),(4,'tan')]:
            surface(m,[r[k:k+2] for r in rows])
        for s in [-1,1]:
            box('tan',(x+.266*s,1.433,2.648),(.05,.423,.406),.024)
        box('blue',(x,1.599,3.242),(.67,.205,.251),.089)
        box('shadow',(x,1.177,2.926),(.431,.124,.345),.047)
    # Raised engine covers with matching flag graphics and aft ventilation.
    for s in [-1,1]:
        x=.548*s
        box('ink',(x,1.663,4.632),(1.077,.041,1.96),.017)
        box('top',(x,1.706,4.632),(1.054,.103,1.949),.042)
        box('shadow',(x,1.76,3.947),(.843,.031,.326),.014)
        for i in range(7):box('brushed',(x,1.784,3.814+i*.044),(.792,.014,.013))
        for z in [3.8,4.65,5.48]:box('brushed',(1.035*s,1.766,z),(.114,.026,.119),.008)
        def flag(u,v,h):
            return (x+s*((u-.5)*.808+.064*sin(v*tau)),1.769+h,4.207+1.151*v+.161*(u-.5))
        for i in range(13):
            surface('white' if i%2 else 'warred',[[flag((i+u)/13,v,0) for u in (0,1)] for v in seq(13)])
        surface('base',[[flag(u*.517,v*.485,.007) for u in (0,1)] for v in seq(9)])
        for a in range(5):
            for b in range(5):oval('white',lambda u,v:flag(.055+.10*a+.031*(u-.5),.046+.094*b+.024*(v-.5),.013),6)
        rod('umber',flag(-.017,-.015,.009),flag(.989,-.015,.009),.021)
        box('shadow',(x,1.451,5.94),(.831,.181,.073),.017)
        for j in range(6):box('brushed',(x+.115*(j-2.5),1.452,5.987),(.019,.15,.02))

def warpath_helm():
    """Three crew console, based on Warpath's 1984 layout and current refit."""
    info['style']='apache'
    info['eye']=[0,2.218,2.96]
    paint.update({'instrument':('leather','23262b',.62,.02),
        'enamel':('paint','133d94',.18,.34),'tab':('paint','ffbb13',.34,.3),
        'dialGlass':('glass','add3ee',.113,.13)})
    rig('Scuttle')
    # A shallow V in plan, leather shelf beneath and a raised coaming above.
    def arc(x):return 1.694+.248*x*x
    def top(x):return 1.986-.105*x*x
    xs=[-1.08+2.16*t for t in seq(48)]
    for x in [-1,1]:
        box('hide',(1.079*x,1.658,1.997),(.084,.435,.777),.029)
    surface('instrument',[[(x,top(x),1.412+.143*x*x),(x,top(x),arc(x))] for x in xs])
    surface('instrument',[[(x,top(x),arc(x)),(x,top(x)-.242,arc(x)+.11)] for x in xs])
    rail('hide',[(x,top(x),arc(x)) for x in xs],.011)
    surface('instrument',[[(x,top(x)-.243,arc(x)+.098),(x,1.691,2.372)] for x in xs])
    surface('hide',[[(x,1.692,2.372),(x,.771,2.372)] for x in xs])
    rail('hide',[(x,1.684,2.372) for x in xs],.018)
    surface('shadow',[[(x,top(x),1.418+.143*x*x),(x,1.85,1.252+.166*x*x)] for x in xs])
    for s in [-1,1]:
        box('instrument',(s*.723,1.224,2.384),(.615,.57,.047),.01)
        rail('enamel',[(s*.996,1.683,2.078),(s*.996,1.777,2.093),(s*.996,1.781,2.317),(s*.996,1.683,2.332)],.014)
        for k in range(4):box('brushed',(s*.723,.851+k*.038,2.422),(.324,.019,.018))
    # Separate compass cards rotate below clear hemispheres.
    for j,x in enumerate([-.763,0,.763]):
        y=top(x)+.009
        z=arc(x)-.124
        rig('Compass '+str(j),(x,y,z),-pi/2)
        disc('shadow',0,0,0,.091,.021,32)
        ring('inox',0,0,.009,.083,.003,32,5)
        glass('card'+str(j),0,0,.146,.146,.013)
        surface('dialGlass',[[ (.074*cos(a*tau)*cos(v*pi/2),.074*sin(a*tau)*cos(v*pi/2),.012+.051*sin(v*pi/2))
                             for a in seq(24)] for v in seq(7)])
        box('tab',(0,.058,.043),(.003,.023,.004))
        for a in [0,pi/2,pi,pi*1.5]:disc('brushed',.086*cos(a),.086*sin(a),.014,.003,.004,6)
    # The photographed gauge arrangement has twin tachs, two stacked
    # banks of smaller instruments and a large outboard speedometer.
    gauges=[(-.746,0,.052,'heading'),(.697,0,.071,'speed'),(.824,.002,.031,'roll'),(.904,.002,.031,'pitch')]
    for s,tag in [(-1,'P'),(1,'S')]:
        gauges.append((.087*s,0,.054,'rpm'+tag))
        for j,label in enumerate(['power','load','thrust','wet','trimDrive','command']):
            x=[.198,.287,.198,.287,.413,.507][j]*s
            gauges.append((x,[.046,.046,-.046,-.046,0,0][j],.033,label+tag))
    def panel(x,v=0,standoff=.006):
        return (x,top(x)-.123+v*.913,arc(x)+.056-v*.407+standoff)
    for i,(x,v,r,label) in enumerate(gauges):
        rig('Instrument '+str(i),panel(x,v),-.422,-math.atan(.49*x))
        for m,h,r0,depth in [('shadow',.001,r+.009,.012),('warred' if i else 'brushed',.009,r+.006,.012),
                             ('shadow',.016,r+.002,.008)]:
            disc(m,0,0,h,r0,depth,24)
        ring('inox' if i==0 else 'scarlet',0,0,.017,r+.003,.002,26,4)
        glass(label,0,0,2*r,2*r,.021)
        disc('dialGlass',0,0,.023,r,.0015,28)
    for i,x in enumerate([-.995,-.821,-.637,-.328,-.012,.334,.562,.577,.978]):
        rig('Snaps '+str(i),panel(x),-.422,-math.atan(.49*x))
        for y in [-.11,.107]:
            disc('shadow',0,y,0,.012,.014,10)
            disc('hide',0,y,.009,.009,.005,10)
    rig('Fuel selectors',panel(-.917),-.422,.411)
    box('dash',(0,0,.006),(.216,.171,.014),.006)
    lettering('ivory','FUEL SYSTEM',lambda u,v:((u-.5)*.084,.062+.009*v,.015),'arial',2)
    for x in [-.05,.05]:
        lettering('ivory','OFF',lambda u,v:(x+(u-.5)*.021,.028+.007*v,.015),'arial',2)
        lettering('ivory','RUN',lambda u,v:(x+(u-.5)*.021,-.035+.007*v,.015),'arial',2)
        ring('brushed',x,0,.014,.042,.001,21,4)
        disc('inox',x,0,.024,.016,.028,16)
        rail('tab',[(x,0,.037),(x,.051,.081),(x,.14,.091)],.009,9)
        for a in [0,pi*.5,pi,pi*1.5]:
            box('ivory',(x+.041*cos(a),.041*sin(a),.016),(.013,.003,.002))
    # Top-mounted switch plates. Ivory paired trim switches for port and
    # starboard, black rubber-boot toggle switches on the starboard plate.
    for i,(x,z,w,d) in enumerate([(-.625,2.303,.288,.089),(-.143,2.303,.265,.089),(.36,2.147,.247,.346)]):
        rig('Switch bank '+str(i),(x,1.721-.025*x*x,z),-pi/2-.071)
        box('enamel',(0,0,.004),(w,d,.009),.004)
        for s in (-1,1):
            for a in (-1,1):disc('inox',s*(w*.5-.009),a*(d*.5-.009),.01,.005,.004,7)
        if i<2:
            for j in range(4):
                a=(j-1.5)*w*.22
                box('shadow',(a,0,.011),(.047,.054,.009),.004)
                for s in [-1,1]:box('ivory',(a+s*.01,0,.021),(.015,.039,.019),.004)
                box('white',(a,.031,.011),(.031,.003,.003))
        else:
            for j in range(12):
                a=(j%3-1)*.067;b=(j//3-1.5)*.081
                disc('shadow',a,b,.015,.017,.018,12)
                disc('brushed',a,b,.026,.011,.007,10)
                rod('inox',(a,b,.025),(a,b+.009,.047),.004,7)
                rod('hide',(a,b+.009,.04),(a,b+.014,.059),.007,7)
                caption=['PUMP','FAN','AUX','PORT','BILGE','STBD','NAV','LIGHTS','HORN','IGN','START','IGN'][j]
                lettering('white',caption,lambda u,v:(a+.044*(u-.5),b+.028+.009*v,.011),'arial',2)
    rig('Trim board',(0,1.73,2.015),-pi/2-.097)
    box('dash',(0,0,0),(.186,.375,.022),.009)
    box('shadow',(0,.088,.024),(.178,.183,.034),.011)
    ring('brushed',0,.091,.045,.066,.002,32,4)
    lettering('ivory','APACHE',lambda u,v:((u-.5)*.113,.075+.022*v,.045),'georgiab',2)
    for j in [-1,1]:
        for k in range(2):
            x=(.031+.026*k)*j
            box('brushed',(x,-.08,.012),(.011,.147,.008),.003)
        for k in range(9):box('white',(.047*j,-.015-.017*k,.019),(.066,.002,.002))
        lettering('white','DRIVES' if j<0 else 'TABS',lambda u,v:(.046*j+.067*(u-.5),-.176+.011*v,.015),'arial',2)
    rig('TrimIndicators',(0,1.749,2.093),-pi/2-.097)
    for x in [-.06,-.032,.032,.06]:box('scarlet',(x,0,0),(.022,.006,.007))
    # Warpath uses paired levers mounted in the dividers between the three bolsters.
    for s in [-1,1]:
        rig('Throttle' if s<0 else 'Shift',(s*.323,1.684,2.562),-.18)
        for sign in [-1,1]:
            x=sign*.025
            box('inox',(x,.084,0),(.014,.179,.037),.005)
            for i in range(4):
                rod('shadow',(x-.008,.051+.032*i,0),(x+.008,.051+.032*i,0),.009,10)
            rod('scarlet' if s<0 else 'hide',(x-.024,.18,0),(x+.024,.18,0),.032,22)
            rod('inox',(x-.025,.18,0),(x+.025,.18,0),.008,12)
        rig('Gate '+str(s))
        for j in range(3):box('brushed',(.321*s+.044*(j-1),1.707,2.553),(.025,.027,.297),.009)
    rig('Column',(0,1.481,2.555),-.379)
    disc('shadow',0,0,-.126,.049,.204,24)
    disc('gold',0,0,-.058,.044,.058,26)
    rig('Steering',(0,1.481,2.555),-.379)
    ring('hide',0,0,0,.171,.016,58,9)
    ring('shadow',0,0,.006,.158,.004,48,5)
    for a in [pi*.056,pi*.944,-pi*.5]:
        box('carbon',(.095*cos(a),.095*sin(a),-.009),(.14,.035,.013),.006,a)
        box('hide',(.115*cos(a),.115*sin(a),.001),(.081,.022,.005),.002,a)
    disc('brushed',0,0,-.011,.052,.035,28)
    disc('dash',0,0,.012,.046,.017,28)
    ring('gold',0,0,.021,.029,.0018,24,5)
    for a in range(6):disc('inox',.038*cos(a*pi/3),.038*sin(a*pi/3),.023,.004,.007,7)

def glass(label,x,y,w,h,z):
    # Flat, separately addressable LCD or dial face. Keep the texture in
    # instrument space even as the console rolls.
    part('face_'+label,[(x+dx*w/2,y+dy*h/2,z) for dx,dy in [(-1,-1),(1,-1),(1,1),(-1,1)]],[(0,1,2,3)])
    info['screens'][label]=[x,y,w,h]

def finish_parts():
    for (pivot,tag,radius,smooth),(vs,fs) in batches.items():
        if tag not in mats:
            finish,hexcode,rough,metal=paint.get(tag,paint['dash'])
            rgb=linear(accent[key] if tag=='accent' else hexcode)
            mats[tag]=material(tag,rgb,rough,metal,.112 if tag=='dialGlass' else .34 if tag=='glass' else 1)
            if tag=='glass':
                bs=mats[tag].node_tree.nodes.get('Principled BSDF').inputs
                bs['Alpha'].default_value=.36 if key not in ('offshore','f1','unlimited','b24') else .71
            if finish in ('paint','mahogany'):
                bs=mats[tag].node_tree.nodes.get('Principled BSDF').inputs
                bs['Coat Weight'].default_value=.508
                bs['Coat Roughness'].default_value=.128
            if finish=='mahogany':
                varnish(mats[tag],rgb,tag)
            info['materials'][tag]=[finish,rgb,rough,metal]
        obj=create(pivot+' · '+tag,vs,fs,mats[tag],nodes[pivot],rounding=radius,smooth=smooth)
        obj['finish']=tag
        if tag.startswith('face_'):
            uv=obj.data.uv_layers.new(name='Screen')
            for loop,coord in zip(uv.data,[(0,0),(1,0),(1,1),(0,1)]):loop.uv=coord

def unpack(mesh):
    mesh.calc_loop_triangles()
    xyz=np.empty((len(mesh.vertices),3),dtype='<f4')
    mesh.vertices.foreach_get('co',xyz.ravel())
    norm=np.empty((len(mesh.loops),3),dtype='<f4')
    mesh.corner_normals.foreach_get('vector',norm.ravel())
    indices=np.empty(len(mesh.loops),dtype='<i4')
    mesh.loops.foreach_get('vertex_index',indices)
    tris=np.empty((len(mesh.loop_triangles),3),dtype='<i4')
    mesh.loop_triangles.foreach_get('loops',tris.ravel())
    xyzn=np.concatenate((xyz[indices],norm),axis=1)[:,[0,2,1,3,5,4]].copy()
    xyzn[:,[2,5]]*=-1
    return xyzn[tris.ravel()]

def export_model():
    chunks=defaultdict(list)
    deps=bpy.context.evaluated_depsgraph_get()
    for pivot,parent in nodes.items():
        for o in parent.children:
            evaluated=o.evaluated_get(deps)
            mesh=evaluated.to_mesh()
            chunks[pivot,o['finish']].append(unpack(mesh))
            evaluated.to_mesh_clear()
    parts,buf=[],bytearray()
    for (pivot,tag),arrays in chunks.items():
        data=np.vstack(arrays)
        if not np.isfinite(data).all():raise ValueError(key)
        data[:,3:]=np.round(np.clip(data[:,3:],-1,1)*32767)
        unique,ids=np.unique(data,axis=0,return_inverse=True)
        wide=len(unique)>65535
        parts.append([pivot,tag,len(unique),ids.size])
        buf.extend(unique[:,:3].astype('<f4').tobytes())
        buf.extend(unique[:,3:].astype('<i2').tobytes())
        buf.extend(ids.astype('<u4' if wide else '<u2').tobytes())
    info['parts']=parts
    info['triangles']=sum(part[3]//3 for part in parts)
    total=info['triangles']+plan['drive']+plan['extras']
    print(key,'triangles',total,flush=True)
    if total>100000: raise ValueError('Over budget '+key)
    manifest[key]={'body':info['triangles'],'runningGear':plan['drive'],'appendages':plan['extras'],'total':total}
    header=json.dumps(info,separators=(',',':')).encode()
    binary=struct.pack('<I',len(header))+header+buf
    (OUT/(key+'.gz')).write_bytes(gzip.compress(binary,compresslevel=7,mtime=0))


cages=json.loads((ROOT/'tools/sections.json').read_text())
for source in ['fairing','loft_lines','lofts','runabouts','batboat','tunnels','seadoo']:
    path=ROOT/'tools'/(source+'.py')
    exec(compile(path.read_text(encoding='utf8'),str(path),'exec'))

manifest={}
bow_checks={}
for i,(key,plan) in enumerate(plans.items()):
    info={'pivots':{},'materials':{},'screens':{}}
    nodes,mats,batches={},{},defaultdict(lambda:([],[]))
    collection=bpy.data.collections.new(plan['name'])
    scene.collection.children.link(collection)
    root=bpy.data.objects.new(plan['name'],None)
    root.empty_display_size=.1
    collection.objects.link(root)
    root.location=((i%3-1)*6,(1-i//3)*14,0)
    rig('Hull')
    paint.update({
        'base':('paint',plan['base'],.197,.205), 'top':('paint',plan['top'],.202,.09),
        'white':('paint','faf9f3',.218,.09),'cream':('leather','fff2d6' if key in ['aquarama','aster'] else 'e6dfce' if key in ['sport','cat'] else '353e4b',.58,.03),
        'welt':('leather',accent[key],.46,.015),'glass':('glass','42667b',.12,.14),
        'smoke':('glass','183342',.143,.316),'cognac':('leather','bc6a39',.51,.013),
        'teak':('teak','99623e',.52,.012),'honey':('teak','a96736',.34,.013),'cedar':('mahogany','9c4624',.194,.024)
    })
    paint['navy']=('paint','103277',.239,.167)
    suit(belt='c52921',belly='18232b')
    if key=='aquarama':aquarama()
    elif key=='warpath':warpath()
    elif key=='b24':batboat()
    elif key=='pwc':rxp()
    elif key in ('unlimited','f1','cat'):{'unlimited':unlimited,'f1':dac,'cat':mti}[key]()
    else:{'aster':camira,'sport':spx,'offshore':cigarette}[key]()

    if key=='warpath':warpath_helm()
    else:helm()
    finish_parts()
    fair_parts(nodes,info,cages.get(key))
    bpy.context.view_layer.update()
    export_model()
    # Pack the display cards for material preview. Browser dials use live telemetry.
    for o in collection.objects:
        tag=o.get('finish','')
        if not tag.startswith('face_'):continue
        label='card' if tag.startswith('face_card') else tag[5:]
        style='ivory' if info.get('style')=='ivory' else 'sport'
        png=ROOT/'node_modules'/'studio-dials'/(style+'-'+label+'.png')
        if not png.exists():continue
        tree=o.active_material.node_tree
        image=tree.nodes.new('ShaderNodeTexImage')
        image.image=bpy.data.images.load(str(png),check_existing=True)
        if not image.image.packed_file:image.image.pack()
        bs=tree.nodes['Principled BSDF']
        tree.links.new(image.outputs['Color'],bs.inputs['Base Color'])
        tree.links.new(image.outputs['Alpha'],bs.inputs['Alpha'])
        tree.links.new(image.outputs['Color'],bs.inputs['Emission Color'])
        bs.inputs['Emission Strength'].default_value=.525
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active
        space.shading.color_type='MATERIAL'
        space.overlay.show_overlays=False
        space.region_3d.view_distance=31
        space.region_3d.view_rotation=Vector((.45,.64,-.83)).to_track_quat('-Z','Y')
(OUT/'bow-lines.json').write_text(json.dumps(bow_checks,indent=1)+'\n')
(OUT/'triangles.json').write_text(json.dumps(manifest,indent=2)+'\n')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'KEEL-Fleet.blend'),compress=True)
