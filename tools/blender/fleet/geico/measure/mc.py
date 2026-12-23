"""mc.py key x0 y0 x1 y1 step out  (repeatable, separated by --)"""
import sys,glob
from PIL import Image,ImageDraw,ImageFont
B="C:/Claude Scratch/BoatSim/refs/geico/"
FT=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',17)
def crop(key,x0,y0,x1,y1,step,out,W=1900,Hmax=1450,gamma=1.0):
    f=[p for p in glob.glob(B+'0*/'+key+'.*')][0]
    im=Image.open(f).convert('RGB').crop((x0,y0,x1,y1)); k=min(W/(x1-x0),Hmax/(y1-y0))
    im=im.resize((round((x1-x0)*k),round((y1-y0)*k)),Image.LANCZOS)
    d=ImageDraw.Draw(im,'RGBA'); st=dict(fill=(255,40,0,255),font=FT,stroke_width=2,stroke_fill=(255,255,255,255))
    for x in range((x0//step+1)*step,x1,step):
        X=(x-x0)*k; d.line([X,0,X,im.height],fill=(255,60,0,80)); d.text((X+2,2),str(x),**st)
    for y in range((y0//step+1)*step,y1,step):
        Y=(y-y0)*k; d.line([0,Y,im.width,Y],fill=(255,60,0,80)); d.text((2,Y+1),str(y),**st)
    im.save('img/'+out,quality=90); print(out,im.size,round(k,3))
if __name__=='__main__':
    a=' '.join(sys.argv[1:]).split(' -- ')
    for s in a:
        p=s.split(); crop(p[0],*map(int,p[1:6]),p[6])
