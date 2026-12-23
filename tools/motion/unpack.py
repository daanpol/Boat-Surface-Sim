# python unpack.py <tool result file> <name>: keeps the measured coordinates of one clip, no pictures
import json,sys,pathlib
raw=pathlib.Path(sys.argv[1]).read_text(encoding='utf8')
try: raw=json.loads(raw)[0]['text']
except Exception: pass
raw=raw.strip()
dec=json.JSONDecoder()
pos=raw.index('"')
text,_=dec.raw_decode(raw[pos:])      # the page hands over a JSON string inside a string
d=json.loads(text)
out=pathlib.Path(__file__).parent/(sys.argv[2]+'.json')
out.write_text(json.dumps(d,separators=(',',':')))
print(out,len(d['t']),len(d['p']),'points')
