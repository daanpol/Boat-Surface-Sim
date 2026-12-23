// How many triangles a lens at eye height sees, see water-mesh.js.
export const waterTriangleCounts=[165888,401408,663552,1000000,1500000,2000000];

// Zero inherits the active profile, parent spectrum, or device default.
const fft=[128,256,512,1024,2048,4096];
const mask=[128,256,384,512,640,768,896,1024,1536,2048];
const view=[384,512,640,768,896,1024,1280,1536,1920,2048,2560,3072,3840];
export const internalMaps={
  swellResolution:['Wind waves · 23 to 2.3 m',fft],
  windResolution:['Wind waves · 2.3 to 0.4 m',fft],
  capillaryResolution:['Ripples · 40 to 1 cm',fft],
  detailResolution:['Star field and noise',[128,256,512,1024]],
  crestResolution:['Long wave slopes',fft],
  crestTrailResolution:['Whitecap foam',[128,160,256,384,512,768,1024,1536,2048]],
  foamResolution:['Foam texture',[128,256,512,1024]],
  cutoutResolution:['Hull cutout',mask],
  trailResolution:['Wake foam',mask],
  falloutResolution:['Settled spray rows',[128,192,256,352,512,704,1024]],
  reflectionWidth:['Reflection width',view],
  refractionWidth:['Refraction width',view]
};
export const mapDefaults=Object.fromEntries(Object.keys(internalMaps).map(key=>[key,0]));
export function checkMapSizes(s){
  for(const [key,[,choices]] of Object.entries(internalMaps)){
    if(s[key]!==0&&!choices.includes(s[key]))throw new RangeError('Invalid water map size · '+key);
  }
}

export function mapSizes(s,p,hardware){
  checkMapSizes(s);
  const trail=s.trailResolution||p.trail;
  const bands=[s.swellResolution||p.spectrum,s.windResolution||p.spectrum,s.capillaryResolution||p.spectrum];
  return {
    swellResolution:bands[0],windResolution:bands[1],capillaryResolution:bands[2],
    crestResolution:s.crestResolution||(hardware?512:256),
    detailResolution:s.detailResolution||256,foamResolution:s.foamResolution||512,
    crestTrailResolution:s.crestTrailResolution||(hardware?1024:384),
    trailResolution:trail,falloutResolution:s.falloutResolution||Math.min(trail,352),
    cutoutResolution:s.cutoutResolution||p.cutout,
    reflectionWidth:s.reflectionWidth||p.reflection[hardware?0:1],
    refractionWidth:s.refractionWidth||p.refraction[hardware?0:1]
  };
}

// New trials pin the wind sea at 256² independently of optical quality. A
// smaller transform repeats its pattern sooner. Zero means the preset's size.
export const resolutionDefaults={
  ...mapDefaults,
  waterResolution:'high',waterTriangles:0,spectralResolution:256,wakeResolution:256,wakeSpacing:0
};

// Reflection widths are for a discrete GPU and for software WebGL.
// Overrides affect only the mesh or spectrum, leaving all other optics alone.
export const waterProfiles={
  standard:{triangles:165888,
    spectrum:128,cutout:384,trail:352,reflection:[896,448],refraction:[640,384],
    sharpness:0,pixelRatio:1.75,pixels:[3300000,950000]},
  high:{triangles:401408,
    spectrum:256,cutout:640,trail:528,reflection:[1344,704],refraction:[1024,576],
    sharpness:.28,pixelRatio:2,pixels:[5200000,1440000]},
  ultra:{triangles:663552,
    spectrum:512,cutout:896,trail:704,reflection:[1920,960],refraction:[1536,864],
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
  if(!profiles.has(id))profiles.set(id,{...base,triangles,spectrum});
  return profiles.get(id);
}
