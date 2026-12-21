"""Studio stills from the actual editable Blender file."""
import bpy, math, sys, json
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parents[1]
args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0])
model_dir=Path(args[5]) if len(args)>5 else ROOT/'models'
bpy.ops.wm.open_mainfile(filepath=str(model_dir/'KEEL-Fleet.blend'))
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=int(args[1])
scene.cycles.use_denoising=True
scene.cycles.max_bounces=5
scene.cycles.transparent_max_bounces=8
scene.cycles.use_adaptive_sampling=True
prefs=bpy.context.preferences.addons['cycles'].preferences
prefs.refresh_devices()
if any(d.type=='OPTIX' for d in prefs.devices):
    prefs.compute_device_type='OPTIX'
    for d in prefs.devices:d.use=(d.type=='OPTIX')
    scene.cycles.device='GPU'
scene.render.resolution_x=int(args[2])
scene.render.resolution_y=int(args[2])*9//16
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=-.52
world=bpy.data.worlds.new('Studio sky')
scene.world=world
world.use_nodes=True
sky=world.node_tree.nodes['Background'].inputs
sky[0].default_value=(.69,.81,1.,1)
sky[1].default_value=.53
data=bpy.data.cameras.new('Studio')
camera=bpy.data.objects.new('Studio',data)
scene.collection.objects.link(camera)
scene.camera=camera
def point(o,where):
    o.rotation_euler=(Vector(where)-o.location).to_track_quat('-Z','Y').to_euler()
def soft(label,xyz,energy,w,h,rgb):
    lamp=bpy.data.lights.new(label,'AREA')
    lamp.shape='RECTANGLE'
    lamp.energy=energy
    lamp.color=rgb
    lamp.size=w
    lamp.size_y=h
    obj=bpy.data.objects.new(label,lamp)
    obj.location=xyz
    scene.collection.objects.link(obj)
    point(obj,(0,0,.7))
soft('Key',(-5,5,8),980,8,4,(1,.897,.794))
soft('Stern rim',(4,-4,6),1660,8,1.9,(.816,.926,1.))
soft('Edge',(-4,-6,3),741,6,1.7,(1,.932,.84))
soft('Roof',(0,1,11),945,4,10,(.911,.961,1.))
bpy.ops.mesh.primitive_plane_add(size=350,location=(0,0,-.071))
floor=bpy.context.object
mat=bpy.data.materials.new('Cyclorama')
mat.use_nodes=True
sh=mat.node_tree.nodes['Principled BSDF'].inputs
sh['Base Color'].default_value=(.225,.285,.346,1)
sh['Roughness'].default_value=.69
floor.data.materials.append(mat)
# The gear file is generated from neutral, unselected simulator hardware.
gear_file=ROOT/'node_modules/studio-gear.json'
running_gear=json.loads(gear_file.read_text()) if gear_file.exists() else {}
def install_gear(name,c,root):
    for color,rough,metal,vs,fs in running_gear.get(name,[]):
        mesh=bpy.data.meshes.new('Neutral hardware')
        mesh.from_pydata(vs,[],fs)
        mesh.update()
        o=bpy.data.objects.new('Neutral hardware',mesh)
        c.objects.link(o)
        o.parent=root
        m=bpy.data.materials.new('Drive')
        m.use_nodes=True
        v=m.node_tree.nodes.get('Principled BSDF').inputs
        v['Base Color'].default_value=(*color,1)
        v['Roughness'].default_value=rough
        v['Metallic'].default_value=metal
        mesh.materials.append(m)

collections=list(scene.collection.children)
for c in collections:c.hide_render=True
names=['aster','warpath','aquarama','sport','offshore','cat','unlimited','f1','pwc','b24']
lengths=[11.99,12.5,8.78,5.944,12.65,10.3632,9.2,5.2,3.318,7.3]
heights=[1.28,.97,.787,.829,1.15,1.016,1.19,.695,.672,.76]
for name in args[3].split(','):
    i=names.index(name)
    c=collections[i]
    root=next(o for o in c.objects if not o.parent)
    root.location=(0,0,0)
    install_gear(name,c,root)
    floor.location.z=-.736 if name=='unlimited' else -.373 if name in ('b24','pwc','f1','sport') else -.551
    c.hide_render=False
    scene.view_layers[0].update()
    target=Vector((0,0,heights[i]))
    for angle in args[4].split(','):
        camera.data.type='ORTHO'
        camera.data.shift_x=0
        camera.data.shift_y=0
        floor.hide_render=False
        d=lengths[i]
        direction=Vector((-.846,.712,.419))
        scale=[1.067,1.02,1.125,1.16,1.064,1.099,1.166,1.18,1.31,1.16][i]
        if name in running_gear:scale+=.111 if name in ('f1','sport','cat') else .035
        if angle=='aft':
            direction=Vector((.85,-.83,.744))
            scale*=1.099
        elif angle=='low':
            direction=Vector((.944,.549,.107));scale=1.147
        elif angle=='above':
            direction=Vector((-1,0,530));scale=1.322
        elif angle=='helm-detail':
            direction=Vector((.65,-1.7,1.21));scale=.177
        elif angle=='canopy':
            direction=Vector((.89,.65,.328));scale=.618
        elif angle=='plan':
            direction=Vector((-.02,-.58,1.34));scale=1.896
        elif angle=='side':
            direction=Vector((-1,0,.056));scale=1.331
        elif angle=='fore':
            direction=Vector((-1,0,.026));scale=.662
        elif angle=='fore-plan':
            direction=Vector((-.001,0,1.));scale=.776
        elif angle=='fore-quarter':
            direction=Vector((-.8,.58,.48));scale=.796
        camera.data.ortho_scale=d*scale
        focus=Vector((0,-.655,1.055)) if angle=='canopy' else target
        if angle=='helm-detail':focus=Vector((0,-2.047,1.757))
        if angle.startswith('fore'):
            focus=Vector((0,d*.218,heights[i]))
            if name in ('unlimited','f1'):focus.z=.61
            if angle=='fore-plan':focus.x=0
        camera.location=focus+direction.normalized()*d*2.52
        point(camera,focus)
        scene.render.film_transparent=False
        scene.render.image_settings.color_mode='RGB'
        scene.render.resolution_x=int(args[2])
        scene.render.resolution_y=int(args[2])*9//16
        if angle.startswith('fit'):
            from mathutils import Matrix
            poses=json.loads((ROOT/'References/KEEL35/poses.json').read_text())
            views=[p for p in poses if p['boat']==name]
            index=int(angle[3:] or '0')
            if index>=len(views):continue
            shot=views[index]
            *_,scale,inv,tx,ty=shot['pose']
            w,_,h=shot['rect']
            right,up,axis=shot['basis']
            floor.hide_render=True
            scene.render.resolution_x=w
            scene.render.resolution_y=h
            scene.render.film_transparent=True
            scene.render.image_settings.color_mode='RGBA'
            camera.matrix_world=Matrix((right,up,axis)).transposed().to_4x4()
            camera.location=Vector(axis)/inv
            data.type='PERSP'
            data.clip_end=1/inv+50
            data.sensor_fit='HORIZONTAL'
            data.lens=data.sensor_width*scale/inv/w
            data.shift_x=.5-tx/w
            data.shift_y=(ty-h*.5)/w
        if angle=='helm':
            import gzip,json,struct
            with gzip.open(model_dir/(name+'.gz'),'rb') as f:
                x,y,z=json.loads(f.read(struct.unpack('<I',f.read(4))[0]))['eye']
            camera.data.type='PERSP'
            camera.data.lens=14 if name=='warpath' else 16
            camera.data.clip_start=.024
            camera.location=(x,-z,y)
            point(camera,camera.location+Vector((0,1,-.60 if name=='warpath' else -.393)))
        scene.render.filepath=str(out/('KEEL-35-'+angle+'-'+name+'.png'))
        bpy.ops.render.render(write_still=True)
        print('RENDERED',name,angle,flush=True)
    c.hide_render=True
