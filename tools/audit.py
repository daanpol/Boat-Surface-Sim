"""Create an offline per-photo review, including unfavourable results.
Run after compare.py and reproject.py. Once the compact camera
ledger is present only 'python -B tools/audit.py' is needed for verification.
"""
from multiview import ROOT,OUT,work,trace,model,mesh,data,project,closest,njit,read as read_trace
from compare import silhouette
from fairing import afterbody
from detail import details
import numpy as np
import sys,json,hashlib,argparse
from pathlib import Path
sys.path.insert(0,str(work/'deps'))
import cv2
from functools import lru_cache

def read(p):
    return json.loads(p.read_text(encoding='utf8'))
def landmarks(r):
    w,dy,_=r['rect']
    f=500/w
    def move(v):return (np.array(v)+[0,dy])*f
    pairs=r['outline']['samples']+r['fittings']['samples']
    points=np.array([move(t) for _,t,p in pairs])
    match=np.array([move(p) for _,t,p in pairs])
    dist=100*np.linalg.norm(points-match,axis=1)/(r['span']*f)
    p=r['pose'][:]
    p[3]*=f
    p[5:]=move(p[5:]).tolist()
    return dict(pose=p,points=points.tolist(),match=match.tolist(),err=dist.tolist(),span=r['span']*f,worst=dist.max())

@njit(cache=True)
def raster(xy,faces,h,w):
    # For display only. Metrics use the subpixel edge scan in multiview.py.
    im=np.zeros((h,w),np.uint8)
    for i in range(len(faces)):
        a,b,c=faces[i]
        x1,y1=xy[a];x2,y2=xy[b];x3,y3=xy[c]
        for y in range(max(0,int(np.ceil(min(y1,y2,y3)))),min(h,1+int(np.floor(max(y1,y2,y3))))):
            lo=1e10;hi=-lo
            for ax,ay,bx,by in ((x1,y1,x2,y2),(x2,y2,x3,y3),(x3,y3,x1,y1)):
                if ay==by or y<min(ay,by) or y>max(ay,by):continue
                x=ax+(y-ay)*(bx-ax)/(by-ay)
                lo=min(lo,x);hi=max(hi,x)
            if hi>=lo:
                for x in range(max(0,int(np.floor(lo))),min(w,int(np.ceil(hi))+1)):im[y,x]=1
    return im

@lru_cache(maxsize=22)
def triangles(boat,directory):
    v,e=mesh(boat,directory)
    faces=np.column_stack([e[:len(e)//3],e[len(e)//3:len(e)*2//3,1]])
    return v,faces

def path(boat,p,h,w,directory=ROOT/"models"):
    v,f=triangles(boat,directory)
    img=raster(project(p,v)*3,f,round(1500*h/w),1500)
    lines=cv2.findContours(img,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
    return ''.join('M'+' '.join('%d,%d'%(x,y) for x,y in cv2.approxPolyDP(c,.86,True)[:,0])+'Z' for c in lines if cv2.contourArea(c)>4)
def build(observations,previous):
    rows=[]
    for k in trace:
        item=read(observations/(k+'.json'))
        item['kind']='Contour'
        rows.append(item)
    for r in read(OUT/'poses.json'):
        k=r['photo']
        rows.append(dict(key=k,boat=r['boat'],kind='Control',**landmarks(r)))
    for r in details():rows.append(dict(kind='Detail',before=None,**r))
    old=read(previous)
    for b,h in old['sha256'].items():
        assert hashlib.sha256((previous.parent/(b+'.gz')).read_bytes()).hexdigest()==h,b
    index={r['key']:r for r in old['views']}
    assert set(index)=={r['key'] for r in rows}
    for r in rows:
        k=r['key']
        prior=index[k]
        assert r['boat']==prior['boat'] and r['kind']==prior['kind'],k
        assert np.allclose(r['points'],prior['points']) and np.isclose(r['span'],prior['span']),k
        if r['kind']=='Detail':continue
        w,h=data[k]['dimensions']
        r['initial']=prior.get('initial',prior['before'])
        r['v351']=prior.get('v351',prior['before'])
        r['before']=prior['worst']
        r['priorOutline']=path(r['boat'],prior['pose'],h,w,previous.parent)
    hashes={b:hashlib.sha256((ROOT/'models'/(b+'.gz')).read_bytes()).hexdigest() for b in set(r['boat'] for r in rows)}
    ledger.write_text('{\n  "sha256": '+json.dumps(hashes,sort_keys=True)+',\n  "views": [\n    '+',\n    '.join(json.dumps(r,separators=(',',':')) for r in rows)+'\n  ]\n}\n',encoding='utf8')

def check_control(row, spec):
    # Recreate the control comparison at its original sampling resolution.
    boat,key,(width,dy,_),span,_,_,marks,outline=spec
    p=np.asarray(row['pose']).copy()
    f=500/width
    p[3]/=f
    p[5:]=p[5:]/f-[0,dy]
    assert np.isclose(row['span'],span*f),key
    verts,edges=mesh(boat)
    xy=silhouette(edges,project(p,verts),outline)
    points=[m[1] for m in xy]+[m[4:6] for m in marks]
    anchors=afterbody(np.asarray([m[1:4] for m in marks],dtype=float),read(ROOT/'tools/sections.json')[boat])
    match=[m[2] for m in xy]+project(p,anchors).tolist()
    assert np.allclose((np.asarray(points)+[0,dy])*f,row['points']),key
    assert np.allclose((np.asarray(match)+[0,dy])*f,row['match'],atol=1.e-4),key

def verify():
    manifest=read(ledger)
    rows=manifest['views']
    assert len({r['key'] for r in rows})==len(rows)
    for b,h in manifest['sha256'].items():assert hashlib.sha256((ROOT/'models'/(b+'.gz')).read_bytes()).hexdigest()==h,b
    controls={s[1]:s for s in read(ROOT/'tools/views.json')}
    features={s['key']:s for s in details()}
    assert set(r['key'] for r in rows)==set(trace)|set(controls)|set(features)
    summary={}
    for r in rows:
        k=r['key']
        info=data[k]; b=r['boat']
        assert b==info['boat']
        w,h=info['dimensions']
        points=np.array(r['points'])
        assert np.isfinite(points).all() and (points>=0).all() and (points<=[500,500*h/w]).all(),k
        if r['kind']=='Control':
            check_control(r,controls[k])
        if r['kind']=='Detail':
            for field in ('points','span','match'):
                assert np.allclose(features[k][field],r[field],atol=.005),k
        if r['kind']=='Contour':
            assert np.allclose(read_trace(k)[1],points),k
            assert np.isclose(r['span'],max(np.ptp(points,axis=0))),k
            v,e=model(b)
            s=r['span']
            err,_,match,_=closest(v,e,np.asarray(r['pose']),points,min(.185,s*.00042))
            assert np.allclose(err*100/s,r['err'],atol=.00005),k
            assert np.allclose(match,r['match'],atol=.0001),k
        if r['kind']!='Detail':
            r['outline']=path(b,r['pose'],h,w)
        assert np.allclose(np.linalg.norm(points-r['match'],axis=1)*100/r['span'],r['err']),k
        assert np.isclose(max(r['err']),r['worst']),k
        r.update(src=info['src'],source=info['source'],wh=[w,h],crop=info.get('rect'))
        if not (OUT/r['src']).exists():print('Missing local photo',r['src'])
        if r['kind']=='Detail':continue
        row=summary.setdefault(b,dict(views=0,passed=0,previous=0,worst=0,peak='',samples=0,within=0))
        row['views']+=1
        row['passed']+=int(r['worst']<=1)
        row['previous']+=int(r['before']<=1)
        row['samples']+=len(r['err'])
        row['within']+=sum(e<=1 for e in r['err'])
        if row['worst']<r['worst']:row.update(worst=r['worst'],peak=k)
    for b,t in summary.items():print(b,*t.values())
    print('Totals',[(k,sum(t[k] for t in summary.values())) for k in ('views','passed','previous','samples','within')])
    template=ROOT/'tools/audit.html'
    if template.exists():
        html=template.read_text(encoding='utf8').replace('/*ROWS*/',json.dumps(rows,separators=(',',':')).replace('<','\\u003c'))
        OUT.mkdir(parents=True,exist_ok=True)
        (OUT/'multi.html').write_text(html,encoding='utf8')
if __name__=='__main__':
    ledger=ROOT/'models/photo-checks.json'
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collect',action='store_true')
    parser.add_argument('--observations',type=Path,default=work/'post')
    parser.add_argument('--previous',type=Path,help='Previous ledger next to its original .gz meshes')
    args=parser.parse_args()
    if args.collect:
        if not args.previous:parser.error('Provide the saved --previous ledger for the before/after comparison')
        build(args.observations,args.previous)
    verify()
