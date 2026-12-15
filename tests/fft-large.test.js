import test from 'node:test';
import assert from 'node:assert/strict';
import {getFFT} from '../src/fft.js';

// Mix two oblique complex modes with a DC offset. The second mode crosses
// the half-grid so that both axes exercise high bits in the reversal table.
for(const n of [128,256,512,1024,2048,4096]){
  test(n+'² inverse FFT reproduces both channels across the entire grid',
    {skip:n===4096&&process.env.KEEL_LARGE_GRID!=='1'},t=>{
      const {reversal,inverse}=getFFT(n),mask=n-1;
      const field=new Float32Array(2*n*n);
      const put=(x,y,re,im)=>{
        const i=2*(reversal[y&mask]*n+reversal[x&mask]);
        field[i]=re;field[i+1]=im;
      };
      const kx=n/4+5,ky=-n/2+3;
      put(0,0,.25,-.125);
      put(3,-11,1,0);
      put(kx,ky,0,.5);
      const start=performance.now();
      inverse(field);
      const ms=performance.now()-start;
      // Independent, positive-sign inverse Fourier sum without normalization.
      const cos=Float64Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*i/n));
      const sin=Float64Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*i/n));
      let error=0;
      for(let y=0,i=0;y<n;y++)for(let x=0;x<n;x++){
        const a=(3*x-11*y)&mask,b=(kx*x+ky*y)&mask;
        const re=.25+cos[a]-.5*sin[b],im=-.125+sin[a]+.5*cos[b];
        error=Math.max(error,Math.abs(field[i++]-re),Math.abs(field[i++]-im));
      }
      t.diagnostic('Inverse FFT '+ms.toFixed(1)+' ms, maximum component error '+error.toExponential(3));
      assert.ok(error<2e-6);
    });
}
