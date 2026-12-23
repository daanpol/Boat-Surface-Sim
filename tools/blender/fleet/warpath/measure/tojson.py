import json
b=json.load(open('ba.json')); p='C:/Claude Scratch/BoatSim/wt/boat-warpath/tools/blender/fleet/warpath/cameras.json'
t=',\n'.join([' "note": "Bundle adjustment of marks.json, 14 photos (measure/calibrate.py). R: right, up, back in Blender axes. eye: Blender metres. f, c: photo widths."',*(f' {json.dumps(k)}: {json.dumps(v)}' for k,v in b['cams'].items()),' "points": '+json.dumps(b['points'])])
open(p,'w',newline='\n').write('{\n'+t+'\n}\n')
