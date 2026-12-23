import json,os,shutil
from PIL import Image
B="C:/Claude Scratch/BoatSim/refs/geico/"; R=B+"raw/"; F=B+"frames/"
idx=json.load(open(R+"index.json")); src={v['file']:(v['page'],u) for u,v in idx.items() if v.get('file')}
ck=json.load(open(B+"raw-cockpit/index.json")); src.update({v['file']:(v['page'],u) for u,v in ck.items() if v.get('file') and v['file'] not in src})
KW="frame of https://www.youtube.com/watch?v=-gzCHKRRetQ (Super Boat International, Key West, November 2015)"; S17="frame of https://www.youtube.com/watch?v=c2MunsSI8_c (May 2017)"
S13="frame of https://www.youtube.com/watch?v=P-_JnK8ZMbc (2013 season)"
sets={
'01-Bow':[('g01','frames/kw15-bow-headon-22s.jpg'),('g02','94cedd91.jpg'),('g03','1052fc03.jpg'),('g04','9075efa3.jpg'),('g05','frames/kw15-stbd-bow-93s.jpg'),('g06','frames/kw15-stbd-bow-29s.jpg'),('g07','frames/kw15-crane-stbd-bow-23s.jpg'),('g08','2597c44d.jpg'),('g09','fd3797ce.jpg')],
'02-Side':[('g10','b3db0c03.jpg'),('g11','1c6b8e09.jpg'),('g12','02040c31.jpg'),('g13','0d0c90a9.webp'),('g14','084baf0f.jpg'),('g15','cc7705ac.jpg'),('g16','401f9c47.jpg'),('g17','frames/kw15-port-side-7s.jpg'),('g18','frames/kw15-port-aft-10s.jpg'),('g19','frames/kw15-stbd-side-100s.jpg'),('g20','2d317803.jpg'),('g21','517a311d.jpg'),('g22','97fed6f5.jpg'),('g23','26012586.jpg')],
'03-Stern':[('g30','143cb465.jpg'),('g31','frames/kw15-drives-rudder-95s.jpg'),('g32','frames/kw15-tunnel-tab-94s.jpg'),('g33','frames/kw15-crane-stern-24s.jpg'),('g34','frames/kw15-transom-61s.jpg'),('g35','frames/kw15-transom-63s.jpg'),('g36','frames/s17-stern-126s.jpg')],
'04-Top':[('g40','99edb1f7.jpg'),('g41','4f5329fb.jpg'),('g42','3469a57f.jpg'),('g43','c7960f96.jpg'),('g44','frames/kw15-deck-21s.jpg'),('g45','frames/kw15-plan-26s.jpg'),('g46','frames/kw15-plan-28s.jpg'),('g47','frames/s17-plan-50s.jpg'),('g48','7e26387b.jpg'),('g49','ecf9825e.jpg')],
'05-Cockpit':[('g50','frames/s17-cockpit-118s.jpg'),('g51','frames/s17-cockpit-121s.jpg'),('g52','frames/s17-cockpit-panel-throttleman.jpg'),('g53','frames/s17-cockpit-dash-driver.jpg'),('g54','98899149.jpg'),('g55','frames/kw15-hatch-110s.jpg'),('g56','frames/s17-canopy-95s.jpg'),('g57','4b1cb114.jpg'),('g58','90ca65ca.jpg'),('g59','raw-cockpit/8458786c.jpg'),('g59b','raw-cockpit/4be26c13.jpg')],
'06-Details':[('g60','86ea4d5e.jpg'),('g61','94cfac14.jpg'),('g62','frames/s17-hatches-266s.jpg'),('g63','frames/s17-enginebay-230s.jpg'),('g64','frames/s13-afloat-130s.jpg'),('g65','30912dd4.jpg'),('g66','984d6486.jpg'),('g67','3b52b1a5.jpg')]}
out=[]
for d,l in sets.items():
    os.makedirs(B+d,exist_ok=True)
    for k,f in l:
        p=B+(f if '/' in f else 'raw/'+f)
        if not os.path.exists(p): print('missing',p); continue
        im=Image.open(p).convert('RGB'); q=f'{B}{d}/{k}.jpg'
        if p.endswith('.jpg'): shutil.copy(p,q)
        else: im.save(q,quality=95)
        n=f.split('/')[-1]; s=KW if n.startswith('kw15') else S17 if n.startswith('s17') else S13 if n.startswith('s13') else ' '.join(src.get(n,('?','?')))
        out.append(f'{d}/{k}.jpg | {im.size[0]}x{im.size[1]} | {n} | {s}')
open(B+'sources.txt','w',encoding='utf8').write('Reference photos of Miss GEICO (44 ft Victory catamaran, twin Mercury Racing 1650). For looking at only: never ship, never commit.\nCollected 23 December 2026. g60, g61 and g58 show later hulls with the same drives or cockpit layout.\n\n'+'\n'.join(out)+'\n')
print(len(out))
