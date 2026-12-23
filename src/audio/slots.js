// Places in the scene that make sound. The first sixteen take the outputs of
// up to four engines, the rest are voices of the world. Each place sends ten
// numbers per frame: gain, distance, closing speed, direction x y z, corner
// of the air, mirror image gain, its extra way, share for the room.
export const parts=['exhaust','intake','mech','prop'];
const world=[['bow','water'],['chineP','water'],['chineS','water'],['stern','water'],['wake','water'],['blow','water'],
  ['rotor','heli'],['turbine','heli'],['call0','places'],['call1','places'],['call2','places'],['speaker','places'],
  ['cap0','water'],['cap1','water']];
const engines=4*parts.length;
export const slots={
  width:10,engines,count:engines+world.length,
  bus:[...Array(engines).fill('engines'),...world.map(w=>w[1])],
  ...Object.fromEntries(world.map(([name],i)=>[name,engines+i]))
};
