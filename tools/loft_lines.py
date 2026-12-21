"""Longitudinal lines for KEEL's fixed hulls. No Blender dependencies."""
from bisect import bisect_right
from functools import lru_cache


def bow_sections(samples,length):
    """Retain the actual sheer and running-edge samples for export checks."""
    result={}
    for name in ('sheer','bottom'):
        # The forebody can include a deliberate pad break on a hydroplane.
        # Only the fair run before that break is supplied by its builder.
        values=[p for p in samples[name] if p[2]<=-.003*length]
        result[name]=[[round(float(v),6) for v in point] for point in values]
    return result


def _span(a,b,c,d):
    # Uniform cubic B-spline segment in power form, one cubic per ordinate.
    return tuple(((x+4*y+z)/6,(z-x)/2,(x-2*y+z)/2,(w-x+3*(y-z))/6)
                 for x,y,z,w in zip(a,b,c,d))


def _at(p,t):
    return p[0]+t*(p[1]+t*(p[2]+t*p[3]))


def loft_line(table, transition=None, aft=None):
    """Return all ordinates on the same section at a given axial coordinate.

    Use the axial coordinate as a spline dimension too. This preserves the
    order of stations and the control polygon's convexity through uneven
    spacing near a stem. Linear end extensions pin both endpoints. A quintic
    blend can preserve stepped stern platforms and cockpit intersections.
    """
    pts=[tuple(r) for r in table]
    if len(pts)<3 or any(len(a)!=len(b) or a[0]>=b[0] for a,b in zip(pts,pts[1:])):
        raise ValueError('Expected increasing stations with matching ordinates')
    if transition and (not aft or not pts[0][0]<transition[0]<transition[1]<=pts[-1][0]):
        raise ValueError('Invalid stern transition')
    def extra(a,b):
        return tuple(2*x-y for x,y in zip(a,b))
    p=[extra(pts[0],pts[1]),*pts,extra(pts[-1],pts[-2])]
    spans=[_span(*p[i:i+4]) for i in range(len(pts)-1)]
    starts=[s[0][0] for s in spans]
    @lru_cache(maxsize=4096)
    def evaluate(z):
        if z<=pts[0][0]:return pts[0][1:]
        if z>=pts[-1][0]:return pts[-1][1:]
        if transition and z>=transition[1]:return aft(table,z)
        portion=spans[max(0,bisect_right(starts,z)-1)]
        # Invert the monotone longitudinal cubic once for the whole section.
        lo,hi=0.,1.
        for _ in range(38):
            t=(lo+hi)*.5
            if _at(portion[0],t)<z:lo=t
            else:hi=t
        values=tuple(_at(v,t) for v in portion[1:])
        if transition and z>transition[0]:
            f=(z-transition[0])/(transition[1]-transition[0])
            w=f**3*(10+f*(-15+6*f))
            return tuple(x+w*(y-x) for x,y in zip(values,aft(table,z)))
        return values
    return evaluate
