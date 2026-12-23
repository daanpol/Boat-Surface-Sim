import re,sys,urllib.request,json,io
from PIL import Image
UA={'User-Agent':"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
v=sys.argv[1]; s=urllib.request.urlopen(urllib.request.Request('https://www.youtube.com/watch?v='+v,headers=UA),timeout=40).read().decode('utf8','ignore')
spec=json.loads('"'+re.search(r'"playerStoryboardSpecRenderer":\{"spec":"([^"]*)"',s).group(1)+'"')
p=spec.split('|'); base=p[0]; L=len(p)-2; f=p[-1].split('#'); w,h,n,c,r=map(int,f[:5]); print(L,f)
import math
tiles=[]
for i in range(math.ceil(n/(c*r))):
    u=base.replace('$L',str(L)).replace('$N',f[6].replace('$M',str(i)))+'&sigh='+f[7]
    tiles.append(Image.open(io.BytesIO(urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=40).read())).convert('RGB'))
fr=[]
for t in tiles:
    for y in range(r):
        for x in range(c):
            if len(fr)<n and (y+1)*h<=t.size[1]: fr.append(t.crop((x*w,y*h,(x+1)*w,(y+1)*h)))
from PIL import ImageDraw
C=int(1920//w); k=0
per=C*int(1200//h)
for a in range(0,len(fr),per):
    S=Image.new('RGB',(C*w,h*math.ceil(min(per,len(fr)-a)/C)))
    d=ImageDraw.Draw(S)
    for i,q in enumerate(fr[a:a+per]): S.paste(q,((i%C)*w,(i//C)*h)); d.text(((i%C)*w+3,(i//C)*h+2),str((a+i)*int(f[5])//1000)+'s',fill=(255,255,0))
    S.save(f'img/sb-{v}-{k}.jpg',quality=88); k+=1
print(len(fr),k)
