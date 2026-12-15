// Inner is the number of uniform cells from the centre to a hull-grid
// edge. Growth controls how quickly outer rings shed edge segments
// before switching to nearly constant angular spacing out to 8 km.
const meshes={
   165888:{pitch:.16,inner:65, growth:1.072},
   401408:{pitch:.08,inner:130,growth:1.065},
   663552:{pitch:.05,inner:190,growth:1.069},
  1000000:{pitch:.04,inner:249,growth:1.066},
  1500000:{pitch:.03,inner:322,growth:1.063},
  2000000:{pitch:.02,inner:380,growth:1.060}
};
export const waterTriangleCounts=Object.keys(meshes).map(Number);

// New trials pin the three wind bands at 128² independently of optical
// quality. A saved or selected zero still means the preset's Auto size.
export const resolutionDefaults={
  waterResolution:'high',waterTriangles:0,spectralResolution:128,wakeResolution:256,wakeSpacing:0
};

// Reflection widths are for a discrete GPU and for software WebGL.
// Overrides affect only the mesh or spectrum, leaving all other optics alone.
export const waterProfiles={
  standard:{...meshes[165888],triangles:165888,
    spectrum:128,cutout:384,trail:352,reflection:[896,448],refraction:[640,384],
    sharpness:0,pixelRatio:1.75,pixels:[3300000,950000]},
  high:{...meshes[401408],triangles:401408,
    spectrum:256,cutout:640,trail:528,reflection:[1344,704],refraction:[1024,576],
    sharpness:.28,pixelRatio:2,pixels:[5200000,1440000]},
  ultra:{...meshes[663552],triangles:663552,
    spectrum:256,cutout:896,trail:704,reflection:[1920,960],refraction:[1536,864],
    sharpness:.40,pixelRatio:2.5,pixels:[8400000,2100000]}
};

const profiles=new Map();
export function waterProfile(name,waterTriangles=0,spectralResolution=0){
  if(!Object.hasOwn(waterProfiles,name))name='high';
  const base=waterProfiles[name];
  const triangles=waterTriangles===0?base.triangles:waterTriangles;
  const spectrum=spectralResolution===0?base.spectrum:spectralResolution;
  if(triangles===base.triangles&&spectrum===base.spectrum)return base;
  if(!waterTriangleCounts.includes(triangles))throw new RangeError('Invalid water triangle count.');
  if(![128,256,512,1024,2048,4096].includes(spectrum))throw new RangeError('Invalid water spectrum size.');
  const id=name+'/'+triangles+'/'+spectrum;
  if(!profiles.has(id))profiles.set(id,{...base,...meshes[triangles],triangles,spectrum});
  return profiles.get(id);
}
