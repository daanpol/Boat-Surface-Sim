// The plot uses acceleration at the helm in hull axes. The head readouts
// come from the moving mass, which can peak after the hull has landed.
function createMeter(card){
  card.innerHTML=`
    <svg viewBox="-36 -36 72 72" aria-hidden="true">
      <g fill="none" stroke="var(--gel3)" stroke-width=".8">
        <circle r="30"/><circle r="15" opacity=".8"/>
        <path d="M-30 0H30M0 -30V30" opacity=".6"/>
      </g>
      <path d="M-4 -29.5L0 -35L4 -29.5Z" fill="var(--gel)"/>
      <g fill="var(--gel2)" id="gTrail"></g>
      <circle id="gBall" r="3.7" fill="var(--buoy)" stroke="#101312" stroke-width="1.1"/>
    </svg>
    <div class="gTotals">
      <span>Head <b id="gHead"></b></span>
      <span>1 s peak <b id="gPeak"></b></span>
    </div>
    <div class="gAxes" aria-label="Acceleration at the helm">
      <span>Forward<b id="gForward"></b></span>
      <span>Right<b id="gRight"></b></span>
      <span>Up<b id="gUp"></b></span>
    </div>`;
  const get=id=>card.querySelector('#'+id);
  const trail=get('gTrail'),ball=get('gBall'),head=get('gHead'),peak=get('gPeak');
  const fwd=get('gForward'),right=get('gRight'),up=get('gUp');
  // Sample in simulation time so pausing or stepping never creates a streak.
  const history=Array.from({length:10},()=>{
    const point=document.createElementNS('http://www.w3.org/2000/svg','circle');
    point.setAttribute('r',2);
    trail.append(point);
    return {point,time:-Infinity};
  });
  const units=(el,value,signed=false)=>{
    const n=Math.round(value*100)/100;
    const label=(signed&&n>0?'+':'')+n.toFixed(2)+' g';
    if(el.textContent!==label)el.textContent=label;
  };
  let next=0,last=-Infinity;
  return r=>{
    if(!r||r.time_s<last||r.time_s-last>.6){
      for(const sample of history)sample.time=-Infinity;
      last=-Infinity;
      if(!r)return;
    }
    const {pilot_forward_g:y,pilot_right_g:x,time_s:t}=r;
    // The rings are 1 and 2 g. Saturate radius only, preserving direction.
    const scale=30/Math.max(2,Math.hypot(x,y));
    const cx=(x*scale).toFixed(2),cy=(-y*scale).toFixed(2);
    if(ball.getAttribute('cx')!==cx)ball.setAttribute('cx',cx);
    if(ball.getAttribute('cy')!==cy)ball.setAttribute('cy',cy);
    if(t-last>=.05){
      const sample=history[next];
      next=(next+1)%history.length;
      sample.point.setAttribute('cx',cx);sample.point.setAttribute('cy',cy);
      sample.time=last=t;
      for(const {point,time} of history)
        point.setAttribute('opacity',Math.max(0,.6-(t-time)).toFixed(2));
    }
    units(head,r.head_g);
    units(peak,r.head_peak_g);
    units(fwd,y,true);
    units(right,x,true);
    units(up,r.pilot_up_g,true);
  };
}

let draw;
export function updateGMeter(r,show){
  const card=document.getElementById('gMeter');
  if(!show){
    if(!card.hidden){card.hidden=true;draw?.(null)}
    return;
  }
  if(card.hidden)card.hidden=false;
  draw??=createMeter(card);
  draw(r);
}
