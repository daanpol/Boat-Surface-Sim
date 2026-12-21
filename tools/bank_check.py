"""Retry difficult views with a wider range of rigid camera rotations.
Use identical settings on the unmodified model and the Blender export.
"""
from bundle import *
from polish import refine
from shutil import copyfile

def retry(key):
    boat,pts,box,init=read(key)
    verts,edges=model(boat)
    saved=folder/(key+'.json')
    start=json.loads(saved.read_text())
    score=start['worst']
    camera_fit=np.array(start['pose'])
    if score<.99:return
    def loss(p):
        span=start['span']
        err=closest(verts,edges,p,pts,min(.185,span*.00042))[0]
        return (max(err)+.025*err.mean())*100/span
    candidate=solve_pose(key,verts,edges,camera_fit,0)
    candidates=[camera_fit,candidate]
    if score>1.10:
        candidates.append(solve_pose(key,verts,edges,None,5))
    best=min(candidates,key=loss)
    evaluate(key,verts,edges,best,trial)
    result=refine(key,trial)
    if result['worst']<score:
        copyfile(trial/(key+'.json'),saved)
        if score-result['worst']>.05 or result['worst']<=1<score:
            print(folder.name,key,round(score,3),'to',round(result['worst'],3),np.round(result['pose'][:3],1),flush=True)

if __name__=='__main__':
    trial=work/'angles'
    trial.mkdir(exist_ok=True)
    for name in ['baseline','post']:
        folder=work/name
        os.environ['KEEL_SOURCE_MODELS']=str(work/'initial' if name=='baseline' else ROOT/'models')
        model.cache_clear()
        keys=[k for k in trace if len(sys.argv)==1 or k in sys.argv or data[k]['boat'] in sys.argv]
        for boat in {data[k]['boat'] for k in keys}:model(boat)
        parallel(retry,keys)
