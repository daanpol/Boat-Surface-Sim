// Numbers as the interface prints them. Everything inside is SI and knots.
const speeds={kn:[1,'kn'],mph:[1.150779448,'mph'],kmh:[1.852,'km/h']};
export const speedUnits=Object.keys(speeds);
export const speedUnit=unit=>speeds[unit][1];
export const speedIn=(knots,unit)=>knots*speeds[unit][0];

export const minus='−';
export const signed=(v,digits=0)=>{
  const text=Math.abs(v).toFixed(digits);
  return Number(text)===0?text:(v<0?minus:'+')+text;
};
export const plain=(v,digits=0)=>v.toLocaleString('en-GB',{minimumFractionDigits:digits,maximumFractionDigits:digits}).replace('-',minus);
const two=n=>String(n).padStart(2,'0');
// Race times are cut, not rounded: 59.999 is not a minute yet.
export function clockTime(seconds){
  const c=Math.floor(Math.max(0,seconds)*100+1e-6);
  return two(Math.floor(c/6000))+':'+two(Math.floor(c/100)%60)+'.'+two(c%100);
}
export const benchTime=t=>two(Math.floor(t/3600))+':'+two(Math.floor(t/60)%60)+':'+(t%60<10?'0':'')+(Math.floor(t%60*10)/10).toFixed(1);
export const hourTime=h=>two(Math.floor(h+1e-6)%24)+':'+two(Math.floor(h*60+1e-6)%60);
export const gapTime=v=>signed(v,2);
export const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]??'th');
// Distances to a mark: close ones to 5 m, so the figure does not flicker.
export function range(metres){
  if(metres>=2000)return (metres/1000).toFixed(1)+' km';
  return (metres>=300?Math.round(metres/10)*10:metres>=60?Math.round(metres/5)*5:Math.round(metres))+' m';
}
export const kilometres=m=>(m/1000).toFixed(2)+' km';
const winds=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
export const compass=deg=>winds[Math.round(((deg%360)+360)%360/22.5)%16];
