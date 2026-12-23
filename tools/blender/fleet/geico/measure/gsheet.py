import sys,os
from PIL import Image,ImageDraw
def sheet(d,out,cols,names,W0=1900,ratio=.66):
    W=int(W0/cols); H=int(W*ratio); rows=(len(names)+cols-1)//cols
    S=Image.new('RGB',(W*cols,H*rows),(20,20,20)); D=ImageDraw.Draw(S)
    for i,n in enumerate(names):
        try: im=Image.open(os.path.join(d,n)).convert('RGB')
        except Exception as e: continue
        s=im.size; im.thumbnail((W-4,H-14)); x,y=(i%cols)*W,(i//cols)*H; S.paste(im,(x,y+12)); D.text((x+2,y),'%s %dx%d'%(n,*s),fill=(255,255,0))
    S.save(out,quality=88)
if __name__=='__main__': sheet(sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4:])
