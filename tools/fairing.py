"""Symmetric smooth section adjustments in KEEL's metre coordinates.
Shared by the offline fitter and the Blender builder. Never pose dependent.
"""
import numpy as np
def weights(v,extent,fine=False):
    width,y0,y1,z0,z1=extent
    # Symmetric starboard/port, keel/deck/canopy, stem to transom.
    x=np.abs(v[:,0])/width
    y=(v[:,1]-y0)/(y1-y0)
    z=(v[:,2]-z0)/(z1-z0)
    def radial(t,n,fall):
        a=np.exp(-((t[:,None]-np.linspace(0,1,n)) *fall)**2)
        return a/a.sum(axis=1,keepdims=True)
    if fine:
        b=radial(x,2,2.4)[:,:,None,None]*radial(y,6,6.1)[:,None,:,None]*radial(z,13,13)[:,None,None,:]
    else:
        b=radial(x,2,1.8)[:,:,None,None]*radial(y,4,3.8)[:,None,:,None]*radial(z,9,9)[:,None,None,:]
    # Suppress longitudinal motion at the ends. Beam changes are limited
    # near maximum section. Keep narrow features crossing the centre fair.
    s=np.column_stack([np.tanh(v[:,0]/(.36*width))*(1-.89*np.clip(x,0,1)**8),
                       np.ones(len(x)),np.sin(np.pi*np.clip(z,0,1))])
    if fine:
        s*=[.036*width,.026*(y1-y0),.006*(z1-z0)]
    else:
        s*=[.057*width,.047*(y1-y0),.011*(z1-z0)]
    return b.reshape(len(v),-1),s

def local_weights(v,shape):
    """Normalised radial basis centred at visible sections of the hull.
    Mirror the field about the keel and pin length and peak beam.
    """
    half,low,high,bow,stern=shape['extent']
    q=v.copy()
    q[:,0]=np.abs(q[:,0])
    centres=np.asarray(shape['centres'])
    radius=np.array(shape['radius'])
    u=q/radius
    c=centres/radius
    d2=(u*u).sum(1)[:,None]+(c*c).sum(1)[None,:]-2*(u@c.T)
    field=np.exp(-np.maximum(d2,0))
    field/=np.maximum(1.,field.sum(1,keepdims=True))
    t=np.clip((q[:,2]-bow)/(stern-bow),0,1)
    scale=np.column_stack([np.tanh(v[:,0]/(.29*half))*(1-np.clip(q[:,0]/half,0,1)**14),
                           np.ones(len(v)),np.minimum(1,12*t*(1-t))])
    return field,scale*shape['travel']

def correct(v,shape):
    result=v.copy()
    for i in range(0,len(v),8192):
        mask,scale=local_weights(v[i:i+8192],shape)
        result[i:i+8192]+=(mask@shape['offsets'])*scale
    return result

def reshape(v,cage):
    if not cage:return v
    result=v.copy()
    for i in range(0,len(v),10000):
        q=v[i:i+10000]
        mask,scale=weights(q,cage['extent'],cage.get('fine',False))
        result[i:i+10000]+=(mask@cage['offsets'])*scale
    result=reshape(result,cage.get("trim"))
    for stage in ("correction","detail"):
        if stage in cage:result=correct(result,cage[stage])
    return result

def afterbody(v,cage):
    """The forward loft is final. No image-space correction may touch it.

    Keep the already fitted transom, cockpit and stern hardware. Use the
    original coordinates to mask *all* layers together. Value, slope and
    curvature of this blend vanish along the midship section.
    """
    if not cage:return v
    lo,hi=cage['extent'][3:5]
    t=((v[:,2]-lo)/(hi-lo)-.50)/.29
    use=t>0.
    result=v.copy()
    if use.any():
        u=np.minimum(t[use],1.)
        w=(u**3*(10+u*(-15+6*u)))[:,None]
        result[use]+=w*(reshape(v[use],cage)-v[use])
    return result

def fair_parts(nodes,info,cage):
    if not cage:return
    # Fixed joinery shares one fairing field with the loft. Preserve rigid
    # local axes, instrument faces, wheel and lever motion on each pivot.
    for name,parent in nodes.items():
        # The Apache scuttle is fixed joinery in hull coordinates. Moving
        # only its origin would detach it from the coaming and gauges.
        if name not in ('Hull','Scuttle'):
            before=np.array([info['pivots'][name][0]],dtype=float)
            pos=afterbody(before,cage)[0]
            info['pivots'][name][0]=pos.tolist()
            parent.location=(pos[0],-pos[2],pos[1])
            continue
        for obj in parent.children:
            me=obj.data
            if obj.type!='MESH':continue
            co=np.empty((len(me.vertices),3),dtype='f')
            me.vertices.foreach_get('co',co.ravel())
            p=afterbody(co[:,[0,2,1]]*[1,1,-1],cage)
            co[:]=p[:,[0,2,1]]*[1,-1,1]
            me.vertices.foreach_set('co',co.ravel())
            me.update()
