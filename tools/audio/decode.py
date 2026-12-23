"""Decode sound files to raw 32 bit floats for Node: decode.py <out folder> <files...>"""
import sys
from pathlib import Path
import numpy as np
import soundfile as sf

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for name in sys.argv[2:]:
    x, rate = sf.read(name, dtype='float32', always_2d=True)
    x[:, 0].astype('<f4').tofile(out/(Path(name).stem+'.f32'))
