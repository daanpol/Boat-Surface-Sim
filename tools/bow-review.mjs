// Package the two sets of matching Cycles renders into an offline viewer.
// Usage: node tools/bow-review.mjs BEFORE AFTER OUTPUT.html
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [before,after,output]=process.argv.slice(2);
if(!output)throw Error('Provide BEFORE AFTER OUTPUT.html');
const fleet={
  aquarama:'Riva Aquarama Special',warpath:'Apache 41 Warpath',aster:'Windy 39 Camira',
  offshore:'Cigarette 42X',b24:'Mannerfelt B24 V-13',cat:'MTI 340X',
  f1:'DAC F1 Team Vietnam',unlimited:'U-11 Miss FLAV-R-PAC',
  sport:'Sea Ray SPX 190 OB',pwc:'Sea-Doo RXP-X 325 RS'
};
const shots={};
for(const id in fleet){
  shots[id]={name:fleet[id]};
  for(const angle of ['fore','fore-plan','fore-quarter']){
    shots[id][angle]=(angle==='fore-quarter'?[after]:[before,after]).map(dir=>{
      const bytes=readFileSync(join(dir,'KEEL-35-'+angle+'-'+id+'.png'));
      return 'data:image/png;base64,'+bytes.toString('base64');
    });
  }
}
writeFileSync(output,`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>KEEL 35.3 · Bow lofts</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b171d;color:#eef6fa;font:15px/1.45 system-ui,sans-serif}
main{width:min(1260px,95vw);margin:2.5vh auto}nav,section,footer,header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
header{margin-bottom:20px;letter-spacing:2px;color:#91acb7;font-size:12px;font-weight:650}b{color:#7ce6d5;font-size:20px;letter-spacing:4px;padding-right:15px}
nav{margin-left:auto}button,select{background:#162b35;color:#e3edf2;border:1px solid #33505b;border-radius:6px;padding:.54em .96em;font:inherit;cursor:pointer}
button:hover,select:hover{border-color:#76dfce}button[aria-pressed=true]{background:#89ebd9;color:#122b30;border-color:#89ebd9}
button:focus-visible,select:focus-visible{outline:2px solid #9defff}
#boat{font-size:clamp(16px,1.8vw,25px);font-weight:600;max-width:90vw;background:transparent;padding:.34em .5em}option{background:#162b35}figure{position:relative;margin:15px 0 12px;aspect-ratio:1100/618;border-radius:9px;overflow:hidden;background:#223743;isolation:isolate}
img{position:absolute;width:100%;height:100%;object-fit:contain;inset:0;pointer-events:none}
#past{clip-path:inset(0 calc(100% - var(--cut)) 0 0)}
#rule{position:absolute;inset:0 auto 0 var(--cut);border-left:2px solid white;box-shadow:0 0 8px #183542}
#rule:after{content:"↔";position:absolute;top:50%;left:-1px;transform:translate(-50%,-50%);border-radius:100%;background:#10232dec;padding:6px 10px;color:white;font-size:20px;border:1px solid white}
input{position:absolute;inset:0;margin:0;width:100%;height:100%;cursor:ew-resize;opacity:0}
figure:has(input:focus-visible){outline:3px solid #7ce6d5}figure span{position:absolute;top:12px;border-radius:4px;background:#0a1a22df;color:white;font-weight:650;padding:5px 10px;pointer-events:none}
#old{left:12px}#fresh{right:12px;color:#91ffed}footer{color:#a7bac3;justify-content:space-between}
#mode{display:flex;gap:6px}#index{margin-left:auto}
@media(max-width:820px){nav{margin-left:0}section{gap:5px}main{font-size:13px}header{margin-bottom:10px}button{padding:7px 10px}#index{display:none}figure span{font-size:11px}}
</style>
<main><header><b>KEEL</b>35.3 &nbsp; / &nbsp; BOW LOFTS <span id="index"></span></header>
<section><select id="boat" aria-label="Boat"></select>
<button id="prev" aria-label="Previous boat">←</button><button id="next" aria-label="Next boat">→</button>
<nav id="angles"><button data-angle="fore">Profile</button><button data-angle="fore-plan">Plan</button><button data-angle="fore-quarter">New bow quarter</button></nav></section>
<figure id="frame"><img id="current" alt="Rebuilt bow"><img id="past" alt="Original bow"><span id="old">35.2</span><span id="fresh">35.3</span>
<div id="rule"></div><input id="drag" type="range" min="0" max="100" value="44" aria-label="Width of previous image"></figure>
<footer><div id="mode"><button data-value="100">Before</button><button data-value="50">Compare</button><button data-value="0">New loft</button></div><div id="tip"></div></footer>
</main><script>
const shots=${JSON.stringify(shots)},ids=Object.keys(shots),$=id=>document.getElementById(id);
let angle='fore',split=44;
for(const id of ids)$('boat').add(new Option(shots[id].name,id));
function cut(value){
 const single=angle==='fore-quarter';
 if(!single)split=+value;
 const n=single?0:split;
 $('drag').value=n;
 $('frame').style.setProperty('--cut',n+'%');
 $('rule').hidden=!n||n===100;$('old').hidden=n<12;$('fresh').hidden=n>88;
 $('past').hidden=$('drag').hidden=single;
 $('mode').style.display=single?'none':'flex';
 $('tip').textContent=single?'Blender Cycles · 35.3':'Drag across the bow to compare matching Blender views.';
 for(const b of $('mode').children)b.setAttribute('aria-pressed',+b.dataset.value===n||(b.dataset.value==='50'&&n>0&&n<100));
}
function show(){
 const a=shots[$('boat').value][angle];
 $('index').textContent=($('boat').selectedIndex+1)+' / '+ids.length;
 $('current').src=a.at(-1);$('past').src=a[0];
 for(const b of $('angles').children)b.setAttribute('aria-pressed',b.dataset.angle===angle);
 cut(split);
}
function advance(t){$('boat').selectedIndex=($('boat').selectedIndex+t+ids.length)%ids.length;show()}
$('boat').onchange=show;$('prev').onclick=()=>advance(-1);$('next').onclick=()=>advance(1);
$('drag').oninput=e=>cut(e.target.value);
for(const b of $('angles').children)b.onclick=()=>{angle=b.dataset.angle;show()};
for(const b of $('mode').children)b.onclick=()=>cut(b.dataset.value);
show();
</script></html>`);
