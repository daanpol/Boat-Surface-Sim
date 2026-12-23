// The same integrator advances thousands of parcels from different emitters.
// Give their motion fields a stable layout regardless of the launch path.
export function flight(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0,aero:0};
}

export function sprayDrop(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0,aero:0,age:0,life:0,seed:0,diameter:0,
    sourceX:0,sourceY:0,sourceZ:0,sheet:0,mist:0,blade:false,chine:false,
    foam:0,scale:0,fine:flight()};
}

// Fans and their settling parcels use one layout even though their
// initial conditions come from different hull and propulsion emitters.
export function fanDrop(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0,aero:0,age:0,life:0,seed:0,size:0,mean:0,
    sx:0,sy:0,sz:0,span:0,shade:0,load:0,fx:0,fz:0,stretch:0};
}

// Smooth, seeded irregularity along the wet edge and through time. Nearby
// launch sites throw related fingers of water, even on a flat sea. Sample
// only at birth so the material keeps its trajectory when the camera moves.
function grain(x,y){
  let h=Math.imul(x,0x1f123bb5)^Math.imul(y,0x5f356495);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return ((h^(h>>>16))>>>0)/4294967296;
}

export function sheetNoise(x,y){
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
  const u=a*a*(3-2*a),v=b*b*(3-2*b);
  return (grain(i,j)*(1-u)+grain(i+1,j)*u)*(1-v)
        +(grain(i,j+1)*(1-u)+grain(i+1,j+1)*u)*v;
}

// The linear part can be cached even when the wind changes every tick.
export function advanceDrop(d,dt,windX,windZ){
  if(dt!==d.step||d.rate!==d.drag){
    d.step=dt;d.rate=d.drag;
    d.loss=1-Math.exp(-d.drag*dt);
    d.travel=d.drag?d.loss/d.drag:dt;
  }
  if(d.aero>0){
    // Bow spray carries the hull's velocity at release. In world space
    // the relevant slip afterwards is the parcel's velocity through air.
    // Split gravity around the exact solution of du/dt = -(a+b|u|)u.
    // b is an effective inverse stopping length for a *packet* of water.
    const halfG=4.903325*dt;
    const x=d.vx-windX,y=d.vy-halfG,z=d.vz-windZ;
    const q=d.aero*Math.sqrt(x*x+y*y+z*z);
    const slip=q*d.travel;
    const remain=(1-d.loss)/(1+slip);
    const travel=q>0?Math.log1p(slip)/q:d.travel;
    d.x+=windX*dt+x*travel;d.y+=y*travel;d.z+=windZ*dt+z*travel;
    d.vx=windX+remain*x;d.vy=remain*y-halfG;d.vz=windZ+remain*z;
    return;
  }
  const drag=d.loss,travel=d.travel,remain=dt-travel;
  d.x+=d.vx*travel+windX*remain;
  d.z+=d.vz*travel+windZ*remain;
  d.y+=d.vy*travel-9.80665*remain/d.drag;
  d.vx+=(windX-d.vx)*drag;d.vz+=(windZ-d.vz)*drag;
  d.vy-=d.vy*drag+9.80665*travel;
}
