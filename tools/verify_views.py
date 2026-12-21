"""Reproject the exported Blender hulls and optimize only rigid cameras."""
from bundle import *
def verify(k):
    v,e=model(data[k]['boat'])
    seeds=[]
    for src in ('trial','baseline','post'):
        path=work/src/(k+'.json')
        if path.exists():seeds.append(np.array(json.loads(path.read_text())['pose']))
    pts=read(k)[1]
    tol=max(np.ptp(pts,axis=0))*.01
    def measure(p):
        err=closest(v,e,p,pts,min(.185,tol*.042))[0]
        return (max(err)+.05*err.mean())/tol
    candidates=seeds[:]
    best=min(seeds,key=measure)
    prior=measure(best)
    if prior>.918:
        for i,s in enumerate(seeds[:2]):
            candidates.append(solve_pose(k,v,e,s,0))
        if min(map(measure,candidates))>1.08 and tries:candidates.append(solve_pose(k,v,e,None,tries))
    best=min(candidates,key=measure)
    return evaluate(k,v,e,best,work/'post')
if __name__=='__main__':
    tries=int(sys.argv[1])
    (work/'post').mkdir(exist_ok=True)
    for boat in sys.argv[2:] or list(dict.fromkeys([data[key]['boat'] for key in trace])):
        model(boat)
        a=parallel(verify,[k for k in trace if data[k]['boat']==boat])
        print(boat,len(a),sum(d['worst']<=1 for d in a),'mean %.3f'%np.mean([f for d in a for f in d['err']]),'worst',sorted([(round(d['worst'],2),d['key']) for d in a])[-3:],flush=True)
