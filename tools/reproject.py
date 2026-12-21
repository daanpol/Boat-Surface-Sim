"""Reproject a Blender export, using the existing ledger and optional fit poses.
Write the new contour observations for audit.py --collect.
"""
import argparse,json
from pathlib import Path
from bundle import model,trace,ROOT,work,read,parallel,solve_pose,closest,np,evaluate
from polish import refine

def measure(r,seeds,folder,restart):
    k=r['key']
    v,e=model(r['boat'])
    pts=read(k)[1]
    tol=np.ptp(pts,axis=0).max()*.01
    def loss(p):
        d=closest(v,e,p,pts,min(.185,tol*.042))[0]
        return (d.max()+.01*d.mean())/tol

    guesses=[np.array(r['pose'])]
    if k in seeds:guesses.append(np.array(seeds[k]))
    best=min(guesses,key=loss)
    if loss(best)>.98:
        guesses.append(solve_pose(k,v,e,best,0))
        if restart and min(map(loss,guesses))>1.02:
            guesses.append(solve_pose(k,v,e,None,restart))
        best=min(guesses,key=loss)
    evaluate(k,v,e,best,folder)
    return refine(k,folder)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('boats',nargs='*')
    p.add_argument('--seeds',type=Path)
    p.add_argument('--restart',type=int,default=0)
    p.add_argument('--out',type=Path,default=work/'post')
    args=p.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    views=json.loads((ROOT/'models/photo-checks.json').read_text())['views']
    for boat in args.boats or sorted({r['boat'] for r in views}):
        rows=[r for r in views if r['boat']==boat and r['kind']=='Contour']
        seeds=json.loads((args.seeds/(boat+'.json')).read_text())['pose'] if args.seeds else {}
        model(boat)
        checks=parallel(lambda row:measure(row,seeds,args.out,args.restart),rows)
        gained=[c['key'] for c,r in zip(checks,rows) if c['worst']<=1<r['worst']]
        lost=[c['key'] for c,r in zip(checks,rows) if c['worst']>1>=r['worst']]
        print(boat,'gains',gained,'lost',lost,'peak %.4f'%max(c['worst'] for c in checks),flush=True)
