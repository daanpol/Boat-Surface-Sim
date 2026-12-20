// The same integrator advances thousands of parcels from different emitters.
// Give their motion fields a stable layout regardless of the launch path.
export function flight(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0};
}

export function sprayDrop(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0,age:0,life:0,seed:0,diameter:0,
    sourceX:0,sourceY:0,sourceZ:0,sheet:0,mist:0,blade:false,
    foam:0,scale:0,fine:flight()};
}

// Fans and their settling parcels use one layout even though their
// initial conditions come from different hull and propulsion emitters.
export function fanDrop(){
  return {x:0,y:0,z:0,vx:0,vy:0,vz:0,drag:0,alpha:0,waterY:0,
    step:0,rate:0,loss:0,travel:0,age:0,life:0,seed:0,size:0,mean:0,
    sx:0,sy:0,sz:0,span:0,shade:0,load:0,fx:0,fz:0,stretch:0};
}

// Exact linear drag. Wind can change every tick without invalidating
// the two coefficients, which depend only on parcel drag and step size.
export function advanceDrop(d,dt,windX,windZ){
  if(dt!==d.step||d.rate!==d.drag){
    d.step=dt;d.rate=d.drag;
    d.loss=1-Math.exp(-d.drag*dt);
    d.travel=d.loss/d.drag;
  }
  const drag=d.loss,travel=d.travel,remain=dt-travel;
  d.x+=d.vx*travel+windX*remain;
  d.z+=d.vz*travel+windZ*remain;
  d.y+=d.vy*travel-9.80665*remain/d.drag;
  d.vx+=(windX-d.vx)*drag;d.vz+=(windZ-d.vz)*drag;
  d.vy-=d.vy*drag+9.80665*travel;
}
