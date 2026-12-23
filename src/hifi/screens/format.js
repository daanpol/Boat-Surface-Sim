// Numbers, times and distances as the displays write them. Pure: a value goes
// in, text comes out, and null stands for a reading the boat does not have.
// The page then draws its own placeholder.
const {abs,ceil,floor,max,min,round}=Math;
const known=Number.isFinite;
const two=x=>String(x).padStart(2,'0');

// Halves round up and a tiny negative number is zero, not minus zero.
export function fixed(x,digits=0){
  if(!known(x))return null;
  const p=10**digits,n=round(abs(x)*p+1e-6)/p;
  return (x<0&&n?'-':'')+n.toFixed(digits);
}
// As many decimals as the field has room for: 8.30, 40.6, 121.
export function compact(x,most=2){
  if(!known(x))return null;
  let digits=most;
  while(digits&&abs(+fixed(x,digits))>=10**(most-digits+1))digits--;
  return fixed(x,digits);
}
export const fraction=(x,lo,hi)=>known(x)?max(0,min(1,(x-lo)/(hi-lo))):0;

export const wrap360=x=>(round(x)%360+360)%360;
export const bearing=x=>known(x)?String(wrap360(x)).padStart(3,'0'):null;

// The hour of the trial stands still, the clock on board does not.
export const hourOf=s=>s.hour+s.time/3600;
export const minuteOf=s=>floor(hourOf(s)*60);
// Local time from decimal hours: [text, AM or PM]. A clock never rounds up.
export function clockText(hour,day24=false){
  if(!known(hour))return null;
  const minutes=floor(hour*60+1e-6)%1440,h=floor(minutes/60),m=two(minutes%60);
  return day24?[two(h)+':'+m,'']:[(h%12||12)+':'+m,h<12?'AM':'PM'];
}
export function lapText(seconds,digits=2){
  if(!known(seconds)||seconds===null)return null;
  const p=10**digits,ticks=round(max(0,seconds)*p+1e-6),whole=floor(ticks/p);
  return floor(whole/60)+':'+two(whole%60)+(digits?'.'+String(ticks%p).padStart(digits,'0'):'');
}
// Gap to the reference: the sign is always there, so the digits stand still.
export function deltaText(seconds,digits=2){
  const text=fixed(seconds,digits);
  return text===null?null:text[0]==='-'?text:'+'+text;
}
// A starting watch: five minutes to the gun, then the time of the race.
export function countdown(since,race){
  return lapText(race>0?floor(race):max(0,ceil(300-since)),0);
}

// Degrees and decimal minutes. Rounding may carry into the next degree.
export function position(degrees,plus,minus,width){
  if(!known(degrees))return null;
  const thousandths=round(abs(degrees)*60000),d=floor(thousandths/60000),m=(thousandths-d*60000)/1000;
  return (degrees<0?minus:plus)+(width===2?' ':'')+String(d).padStart(width,'0')+'°'+m.toFixed(3).padStart(6,'0')+"'";
}

const mile=1609.344,nautical=1852,foot=.3048;
// [text, unit] with the small unit of each system below a tenth of the large one.
export function distance(metres,unit){
  if(!known(metres))return null;
  if(unit==='mi')return metres<.1*mile?[String(round(metres/foot/10)*10),'ft']:[compact(metres/mile),'mi'];
  if(unit==='nm')return metres<.1*nautical?[fixed(metres),'m']:[compact(metres/nautical),'nm'];
  return metres<999.5?[fixed(metres),'m']:[compact(metres/1000),'km'];
}

// What the skipper of each boat reads. Sources: design/boats/<id>.md.
// US gallons in a litre.
export const gallon=.264172;
// miles: of one nautical mile in the unit of the boat. litre: of one litre.
const american={speed:'mph',depth:'ft',distance:'mi',temperature:'F',pressure:'psi',volume:'gal',flow:'GPH',miles:1.150779,litre:gallon};
const nautic={speed:'kn',depth:'m',distance:'nm',temperature:'C',pressure:'bar',volume:'L',flow:'L/H',miles:1,litre:1};
const metric={...nautic,speed:'km/h',distance:'km',miles:1.852};
const fleet={cat:american,offshore:american,sport:american,warpath:american,unlimited:american,pwc:metric,f1:metric};
export const unitsOf=id=>Object.hasOwn(fleet,id)?fleet[id]:nautic;

const steps={
  mi:[20,50,100,200,500].map(n=>[n*foot,n+'ft']).concat([.2,.5,1,2,5,10].map(n=>[n*mile,n+'mi'])),
  nm:[2,5,10,20,50,100].map(n=>[n,n+'m']).concat([.1,.2,.5,1,2,5,10].map(n=>[n*nautical,n+'nm'])),
  km:[2,5,10,20,50,100,200,500].map(n=>[n,n+'m']).concat([1,2,5,10].map(n=>[n*1000,n+'km']))
};
// The longest round distance that is at most room pixels long.
export function scaleBar(pixelsPerMetre,unit,room){
  const list=steps[unit]??steps.nm;
  const [metres,label]=list.findLast(([m])=>m*pixelsPerMetre<=room)??list[0];
  return {metres,label,px:metres*pixelsPerMetre};
}
