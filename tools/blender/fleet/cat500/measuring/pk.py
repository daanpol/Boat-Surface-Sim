"""kf.photos and kf.view maths without Blender."""
import sys,types,math,json
from unittest.mock import MagicMock
from pathlib import Path
import numpy as np
T=Path('C:/Claude Scratch/BoatSim/wt/boat-cat500/tools/blender')
for m in ('bpy','bmesh','mathutils','mathutils.bvhtree','mathutils.geometry','mathutils.kdtree'): sys.modules[m]=MagicMock()
hz=MagicMock(); hz.paths.TOOLS=T; hz.log=lambda *a:print(*a)
def fail(m): raise SystemExit(m)
hz.fail=fail; sys.modules['hz']=hz
sys.path.insert(0,str(T/'lib'))
from kf import photos,view
from PIL import Image
photos._size=lambda b,k: Image.open(view.find_photo(b,k)).size
