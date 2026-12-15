import {ShapeUtils,Vector2} from 'three';

// Vector lettering for the racing liveries. Each pair is a point in a
// 7 by 9 grid, starting at bottom left. A slash separates countershapes.
// Mapping each vertex to a hull station keeps the lettering on the paint
// when the panels taper. There is no font download or raster decal atlas.
const outlines={
  '1':'08 39 59 50 30 37 06',
  '2':'02 24 54 57 07 09 69 78 73 62 22 21 71 70 00',
  '3':'09 69 78 75 64 73 71 60 00 02 52 53 24 25 56 57 07',
  '4':'09 29 24 54 59 79 70 50 52 02',
  '6':'07 29 79 77 27 25 65 74 71 60 10 01/22 52 54 24',
  '7':'09 79 77 30 10 57 07',
  A:'00 07 29 69 78 70 50 53 23 20/25 55 57 27',
  B:'00 09 69 78 75 64 73 71 60/22 52 54 24/25 55 57 27',
  C:'01 08 19 79 77 27 22 72 70 10',
  D:'00 09 59 77 72 50/22 52 57 27',
  E:'00 09 79 77 27 26 65 64 24 22 72 70',
  F:'00 09 79 77 27 25 65 63 23 20',
  I:'20 29 49 40',
  K:'00 09 29 25 59 79 45 70 50 23 20',
  L:'00 09 29 22 72 70',
  O:'01 08 19 69 78 71 60 10/22 52 57 27',
  P:'00 09 69 78 74 63 23 20/25 55 57 27',
  R:'00 09 69 78 74 53 70 50 33 23 20/25 55 57 27',
  T:'09 79 77 47 40 20 27 07',
  U:'09 29 22 52 59 79 71 60 10 01',
  V:'09 29 33 59 79 40 20',
  Z:'09 79 77 22 72 70 00 02 57 07',
  '-':'04 06 76 74'
};
outlines[0]=outlines.O;
const paths=new Map();
function glyph(letter){
  if(paths.has(letter))return paths.get(letter);
  const [outside,...inside]=outlines[letter].split('/').map(path=>
    path.split(' ').map(pair=>new Vector2(+pair[0],+pair[1])));
  const indices=ShapeUtils.triangulateShape(outside,inside);
  const shape={points:[...outside,...inside.flat()],indices};
  paths.set(letter,shape);
  return shape;
}

export function paintWord(f,m,word,project,slant=1.65){
  const pitch=c=>c==='I'?4:c===' '?4.5:8.6;
  const length=[...word].reduce((x,c)=>x+pitch(c),slant-1.6);
  let u=0;
  for(const c of word){
    if(c!==' '){
      const shape=glyph(c);
      const points=shape.points.map(({x,y})=>project((u+x-(c==='I'?2:0)+slant*y/9)/length-.5,y/9-.5));
      for(const [a,b,d] of shape.indices)f.quad(m,points[a],points[b],points[d],points[a]);
    }
    u+=pitch(c);
  }
}

// A stepped lightning slash, used at different scales and mapped to
// either the sponson crown or the profiled side of a racing cowling.
export function darts(f,m,project){
  for(let i=0;i<3;i++){
    const x=-.5+i*.293;
    f.quad(i===2?m.accent:m.white,project(x,-.5),project(x+.202,-.5),
      project(x+.411,.5),project(x+.209,.5));
  }
}
