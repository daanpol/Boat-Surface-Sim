import {playbackBuffer} from './engine-samples.js';

// Synthesise at a fixed crank speed, then run each motor's read head at
// its own RPM. An integer number of complete firing cycles closes the loop.
export const crankRPM=3000;
const rate=24000, period=rate*120/crankRPM, tau=2*Math.PI;
const v8=[1,.51,.61,1,.56,.94,1,.52];
// Relative cylinder pressures over TWO revolutions, exhaust resonance,
// wall damping, high-frequency turbulence, bank delay and intake level.
// These are voicing controls, not manufacturer acoustic measurements.
const recipes={
  diesel6:[[1,.86,.98,.85,1,.79],128,190,.34,.00013,.22],
  bigBlock:[v8,119,155,.50,.00085,.09],
  sprint:[[1,.72,.56,1,.67,.91,1,.62],183,220,.49,.00055,.16],
  classic:[v8,134,143,.22,.0007,.11],
  racing8:[[1,.48,.55,1,.51,.94,1,.47],158,194,.57,.00073,.19],
  four:[[1,.89,.97,.86],164,203,.27,.00015,.18],
  v10:[[1,.66,.97,.61,.92,.72,1,.58,.96,.65],211,248,.44,.00052,.21],
  triple:[[1,.84,.93],159,275,.37,.00031,.20],
  // Two-stroke V6 fires every 60 crank degrees, twice as often as a
  // four-stroke six. A sharper tuned pipe carries the upper harmonics.
  twoStroke:[[1,.56,.91,.63,.97,.55,1,.56,.91,.63,.97,.55],269,357,.56,.00038,.22]
};

export function combustionLoop(ctx,name) {
  const [pattern,hz,decay,rasp,delay,intake]=recipes[name];
  let seed=18371+Math.round(hz);
  const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648)-1;
  const length=period*75, channels=[new Float32Array(length),new Float32Array(length)];
  const pulse=new Float32Array(period), breath=new Float32Array(period), exhaust=new Float32Array(period);
  const scatter=name==='twoStroke'?.00047:name==='diesel6'?.00029:.00036;
  const exhaustHz=name==='twoStroke'?118:name==='v10'?99:name==='racing8'?84:74;
  for(let i=0;i<period;i++){
    const t=i/rate, a=tau*t*hz, e=Math.exp(-decay*t);
    const edge=name==='diesel6'?1.1:name==='twoStroke'?.76:.33;
    pulse[i]=e*(Math.sin(a)+.46*Math.sin(2.13*a)+e*(.31*Math.sin(3.2*a)+edge*Math.sin(7.7*a)));
    exhaust[i]=Math.exp(-135*t)*Math.sin(tau*t*exhaustHz);
    breath[i]=e*(rasp*e+intake*Math.sin(a*.51));
  }
  for(let k=0;k<75*pattern.length;k++){
    const port=pattern[k%pattern.length];
    const cycle=tau*k/(75*pattern.length);
    const pressure=port*(1+.24*noise()+.12*Math.sin(11*cycle)+.075*Math.sin(27*cycle));
    // Broad, irregular exhaust pressure at the collector. Different
    // path lengths through the manifolds smear the narrow firing tone.
    const surge=(.46+noise())*(name==='racing8'||name==='bigBlock'?.84:.58);
    const timing=delay*(port<.8?1:0)+scatter*noise()+.00031*Math.sin(8*cycle)+.00013*Math.sin(21*cycle);
    const start=Math.round(k*period/pattern.length+rate*timing);
    for(let i=0;i<period;i++){
      const n=(length+start+i)%length;
      const signal=pressure*(pulse[i]+.67*breath[i]*noise()+surge*exhaust[i]);
      // The exhaust pressure is correlated between ears. The turbulent
      // part is diffuse so collapsing the mix to mono retains the bass.
      channels[0][n]+=signal+pressure*breath[i]*.72*noise();
      channels[1][n]+=signal+pressure*breath[i]*.72*noise();
    }
  }
  return playbackBuffer(ctx,channels,rate);
}

// Separate intake whine for the supercharged ski and the turbo-diesel.
// Keep it out of the exhaust loop so it can spool down after throttle lift.
export function inductionLoop(ctx,kind) {
  const f=kind==='triple'?620:950, x=new Float32Array(rate*2);
  for(let i=0;i<x.length;i++){
    const t=tau*i/rate, phase=f*t+.8*Math.sin(8*t)+.21*Math.sin(23*t);
    x[i]=Math.sin(phase)+.28*Math.sin(2*phase)+.28*Math.sin(f*1.05*t+.6*Math.sin(13*t));
  }
  return playbackBuffer(ctx,[x],rate);
}
