import sys,re,os,html,json,hashlib,urllib.request,urllib.parse,concurrent.futures as cf,io
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
out=sys.argv[1]; queries=[l.strip() for l in open(sys.argv[2],encoding='utf8') if l.strip()]
os.makedirs(out,exist_ok=True)
def get(u,t=25,ref=None):
    h={'User-Agent':UA,'Accept-Language':'en-US,en'}
    if ref: h['Referer']=ref
    import time
    r=urllib.request.urlopen(urllib.request.Request(u,headers=h),timeout=12); t0=time.time(); b=b''
    while True:
        c=r.read(65536)
        if not c: return b
        b+=c
        if time.time()-t0>25 or len(b)>25e6: raise TimeoutError('slow')
idx=os.path.join(out,'index.json'); seen=json.load(open(idx)) if os.path.exists(idx) else {}
found={}
def search(q,first):
    try: s=get('https://www.bing.com/images/async?q=%s&first=%d&count=50&mmasync=1'%(urllib.parse.quote_plus(q),first)).decode('utf8','ignore')
    except Exception as e: print('search fail',q,e); return []
    r=[]
    for m in re.finditer(r'm="(\{&quot;.*?\})"',s):
        try: j=json.loads(html.unescape(m.group(1)))
        except Exception: continue
        if 'murl' in j: r.append((j['murl'],j.get('purl',''),j.get('t',''),q))
    return r
with cf.ThreadPoolExecutor(4) as ex:
    for r in ex.map(lambda a:search(*a),[(q,f) for q in queries for f in (0,50,100)]):
        for u,p,t,q in r: found.setdefault(u,(p,t,q))
new=[u for u in found if u not in seen]
print(len(found),'found',len(new),'new')
from PIL import Image
hashes={v.get('hash') for v in seen.values() if v.get('hash')}
def dl(u):
    n=hashlib.md5(u.encode()).hexdigest()[:8]
    for e in ('jpg','png','webp'):
        p=os.path.join(out,n+'.'+e)
        if os.path.exists(p): return u,open(p,'rb').read(),None
    try: b=get(u,30,found[u][0] or None)
    except Exception as e: return u,None,str(e)[:60]
    return u,b,None
with cf.ThreadPoolExecutor(12) as ex:
    for u,b,e in ex.map(dl,new):
        p,t,q=found[u]; rec={'page':p,'title':t,'q':q}
        if b:
            try:
                im=Image.open(io.BytesIO(b)); im.load(); g=im.convert('L').resize((9,8)); d=list(g.getdata())
                h=''.join('1' if d[r*9+c]>d[r*9+c+1] else '0' for r in range(8) for c in range(8)); h='%016x'%int(h,2)
                rec.update(size=im.size,hash=h)
                if im.size[0]<380: rec['skip']='small'
                elif h in hashes: rec['skip']='dup'; rec['dupsize']=im.size
                hashes.add(h)
                n=hashlib.md5(u.encode()).hexdigest()[:8]
                if not rec.get('skip') or (rec['skip']=='dup' and im.size[0]>1400):
                    ext={'JPEG':'jpg','PNG':'png','WEBP':'webp'}.get(im.format,'jpg'); rec['file']=n+'.'+ext
                    open(os.path.join(out,rec['file']),'wb').write(b)
            except Exception as ex2: rec['err']=str(ex2)[:60]
        else: rec['err']=e
        seen[u]=rec
        if len(seen)%40==0: json.dump(seen,open(idx,'w'),indent=0)
json.dump(seen,open(idx,'w'),indent=0)
print(sum('file' in v for v in seen.values()),'files')
