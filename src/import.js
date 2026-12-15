// Local, static vessel import. The display model stays separate from the pressure shell.
import {
  Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, LoadingManager,
  Matrix4, Mesh, MeshStandardMaterial, Vector3
} from 'three';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { AMFLoader } from 'three/addons/loaders/AMFLoader.js';
import { VTKLoader } from 'three/addons/loaders/VTKLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const CAD = {
  step: 'ReadStepFile', stp: 'ReadStepFile', iges: 'ReadIgesFile',
  igs: 'ReadIgesFile', brep: 'ReadBrepFile'
};
export const SUPPORTED = ['stl','obj','glb','gltf','fbx','ply','dae','3mf','3ds','amf','vtk','vtp', ...Object.keys(CAD)];
const extension = f => f.name.split('.').pop().toLowerCase();
const mm = 0.001;
const SOFT_LIMIT = 4000;

function surface(geometry) {
  const hasColor = !!geometry.getAttribute('color');
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({
    color: hasColor ? 0xffffff : 0xe7ebef, vertexColors: hasColor, roughness: .48,
    metalness: .12, side: DoubleSide
  }));
}

// Use the same binary from the npm package in both the offline bundle and Node.
let cascade;
async function loadCascade() {
  const factory = (await import('occt-import-js')).default;
  if (typeof window === 'undefined') return factory();
  const compressed = (await import('occt-import-js/dist/occt-import-js.wasm')).default;
  const wasmBinary = gunzipSync(compressed);
  return factory({wasmBinary});
}

async function parseCAD(buffer, ext) {
  const api = await (cascade ??= loadCascade());
  const model = api[CAD[ext]](new Uint8Array(buffer), {
    linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.0007, angularDeflection: 0.3
  });
  if (!model.success) throw new Error('Open CASCADE could not tessellate this file. Check its format and geometry.');
  const result = new Group();
  for (const part of model.meshes) {
    const geometry = new BufferGeometry();
    const {position, normal} = part.attributes;
    geometry.setAttribute('position', new Float32BufferAttribute(position.array, 3));
    if (normal?.array.length) geometry.setAttribute('normal', new Float32BufferAttribute(normal.array, 3));
    geometry.setIndex(part.index.array);
    const mesh = surface(geometry);
    if (part.color) mesh.material.color.fromArray(part.color);
    mesh.name = part.name || '';
    result.add(mesh);
  }
  return result;
}

function meshesOf(group) {
  const parts = [];
  group.traverseVisible(o => {
    if (o.isMesh && o.geometry?.attributes.position && triangleCount(o)) parts.push(o);
  });
  return parts;
}
function triangleCount(o) {
  return Math.floor((o.geometry.index?.count ?? o.geometry.attributes.position.count)/3) *
    (o.isInstancedMesh ? o.count : 1);
}
export function meshOptions(group) {
  return meshesOf(group).map((obj,i) => ({
    id: String(i), name: obj.name || obj.parent?.name || 'Mesh ' + (i+1), triangles: triangleCount(obj)
  }));
}

// Resolve sidecars by basename, including references exported with absolute paths.
// Only user-selected files and embedded resources are allowed.
function localResources(files) {
  const manager = new LoadingManager();
  const byName = new Map(), urls = new Map(), missing = new Set();
  for (const f of files) byName.set(f.name.toLowerCase(), f);
  manager.setURLModifier(url => {
    if (/^(?:blob|data):/i.test(url)) return url;
    let name = url.split(/[?#]/)[0].split(/[\\/]/).pop();
    try { name = decodeURIComponent(name); } catch {}
    const file = byName.get(name.toLowerCase());
    if (!file) {
      missing.add(name);
      // A missing texture must not discard an otherwise useful model.
      if (/\.(?:png|jpe?g|bmp|tiff?|gif|webp|tga|avif|dds|ktx2)$/i.test(name))
        return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP9h2Ta1QAAAABJRU5ErkJggg==';
      throw new Error('Select the model and its companion file “' + name + '” together.');
    }
    if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
    return urls.get(file);
  });
  const done = new Promise(resolve => { manager.onLoad = resolve; });
  manager.itemStart('parse');
  return { manager, missing, async finish() {
    manager.itemEnd('parse');
    await done;
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }};
}

export async function readModel(files) {
  files = Array.from(files);
  const candidates = files.filter(f => SUPPORTED.includes(extension(f)));
  if (!candidates.length) throw new Error('Select a supported 3D model file.');
  if (candidates.length > 1) throw new Error('Select one vessel plus any material, texture and binary companions.');
  const main = candidates[0], ext = extension(main);
  const resources = localResources(files), loader = resources.manager;
  const buffer = await main.arrayBuffer();
  const asText = () => new TextDecoder().decode(buffer);
  let object;
  try {
    switch (ext) {
      case 'obj': {
        const obj = new OBJLoader(loader);
        const mtls = files.filter(f => extension(f) === 'mtl');
        if (mtls.length) {
          const text = (await Promise.all(mtls.map(m => m.text()))).join('\n');
          obj.setMaterials(new MTLLoader(loader).parse(text, ''));
        } else if (/^mtllib /m.test(asText())) resources.missing.add('MTL');
        object = obj.parse(asText());
        break;
      }
      case 'stl': object = surface(new STLLoader(loader).parse(buffer)); break;
      case 'ply': object = surface(new PLYLoader(loader).parse(buffer)); break;
      case 'vtk': case 'vtp': object = surface(new VTKLoader(loader).parse(buffer)); break;
      case '3mf': object = new ThreeMFLoader(loader).parse(buffer); break;
      case 'amf': object = new AMFLoader(loader).parse(buffer); break;
      case '3ds': object = new TDSLoader(loader).parse(buffer,''); break;
      case 'dae': object = new ColladaLoader(loader).parse(asText(),'').scene; break;
      case 'fbx': object = new FBXLoader(loader).parse(buffer,''); break;
      case 'gltf': case 'glb': {
        const decoder = new GLTFLoader(loader).setMeshoptDecoder(MeshoptDecoder);
        object = (await decoder.parseAsync(buffer, '')).scene;
        break;
      }
      default: object = await parseCAD(buffer, ext);
    }
  } finally {
    await resources.finish();
  }
  if (!object || !meshesOf(object).length) throw new Error('No visible mesh faces found. Export surfaces or solids with triangulation.');
  object.traverse(o => {
    if (o.isLight || o.isCamera) o.visible = false;
    if (!o.isMesh) return;
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.castShadow = o.receiveShadow = true;
    for (const m of [o.material].flat()) if (m) m.side = DoubleSide;
  });
  const group = new Group().add(object);
  group.userData.importWarnings = resources.missing.size ? ['Missing materials or textures. Plain surfaces substituted.'] : [];
  const up = CAD[ext] || ['amf','3mf','stl'].includes(ext) ? 'Z' : 'Y';
  const size = new Box3().setFromObject(group).getSize(new Vector3());
  const span = Math.max(size.x,size.y,size.z);
  const scale = CAD[ext] || ['amf','3mf'].includes(ext) ? mm :
    ['glb','gltf','dae'].includes(ext) ? 1 :
    span > 1000 ? mm : ext === 'fbx' && span > 100 ? .01 : 1;
  const forward = size.x > (up === 'Z' ? size.y : size.z) ? 'X' : up === 'Z' ? 'Y' : '-Z';
  return {group, name: main.name.replace(/\.[^.]+$/, ''), up, forward, scale};
}

function axis(name) {
  const v = new Vector3();
  if (!/^[+-]?[XYZ]$/i.test(name)) throw new Error('Specify X, Y, Z or their negatives.');
  v[name.slice(-1).toLowerCase()] = name.startsWith('-') ? -1 : 1;
  return v;
}

function orientation(up, forward, scale) {
  const u = axis(up), f = axis(forward);
  if (u.dot(f)) throw new Error('Up and bow must use different axes.');
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Choose a positive conversion to metres.');
  const starboard = f.clone().cross(u);
  return new Matrix4().makeBasis(starboard, u, f.negate()).transpose().scale(new Vector3(scale,scale,scale));
}

// Transform every referenced triangle corner, including nested groups, reflections
// and per-instance transforms. Rebase before rounding to single precision.
function geometryData(parts, basis) {
  const count = parts.reduce((n,o) => n + triangleCount(o), 0);
  if (count > 3000000) throw new Error('More than three million faces selected. Choose a lower detail hull mesh.');
  const data = new Float64Array(count*9);
  const p = new Vector3(), bounds = new Box3(), mat = new Matrix4(), instance = new Matrix4();
  let at = 0;
  for (const obj of parts) {
    const {index,attributes:{position}} = obj.geometry;
    const end = Math.floor((index?.count ?? position.count)/3)*3;
    for (let k=0; k<(obj.isInstancedMesh?obj.count:1); k++) {
      mat.multiplyMatrices(basis,obj.matrixWorld);
      if (obj.isInstancedMesh) {
        obj.getMatrixAt(k,instance);
        mat.multiply(instance);
      }
      for (let i=0;i<end;i++) {
        const id = index ? index.getX(i) : i;
        p.fromBufferAttribute(position, id).applyMatrix4(mat);
        if (!Number.isFinite(p.x+p.y+p.z)) throw new Error('Invalid vertex or face index in model.');
        bounds.expandByPoint(p);
        p.toArray(data, at);
        at += 3;
      }
    }
  }
  const center = bounds.getCenter(new Vector3());
  center.y = bounds.min.y;
  const size = bounds.getSize(new Vector3());
  if (Math.min(size.x,size.y,size.z) <= 1e-8) throw new Error('The selected mesh must span three dimensions.');
  const tris = new Float32Array(data.length);
  for (let i=0;i<data.length;i+=3) {
    tris[i] = data[i]-center.x;
    tris[i+1] = data[i+1]-center.y;
    tris[i+2] = data[i+2]-center.z;
  }
  return {tris, center, size};
}

// A welded edge has exactly two incident faces. Traverse each connected shell
// independently to repair inconsistent winding, then orient it by signed volume.
function orientShell(tris, epsilon) {
  const vertices = new Map(), xyz = [], faces = [], edges = new Map(), adjacent = [];
  function vertex(i) {
    const key = Math.round(tris[i]/epsilon)+','+Math.round(tris[i+1]/epsilon)+','+Math.round(tris[i+2]/epsilon);
    if (!vertices.has(key)) {
      vertices.set(key,xyz.length);
      xyz.push([tris[i],tris[i+1],tris[i+2]]);
    }
    return vertices.get(key);
  }
  for (let i=0;i<tris.length;i+=9) {
    const a=vertex(i), b=vertex(i+3), c=vertex(i+6);
    if (a===b || b===c || a===c) continue;
    const face = faces.length;
    faces.push([a,b,c]);
    adjacent.push([]);
    for (const [from,to] of [[a,b],[b,c],[c,a]]) {
      const positive = from < to;
      const key = positive ? from+':'+to : to+':'+from;
      const prior = edges.get(key);
      if (prior === null) return null;
      if (!prior) edges.set(key, {face,positive});
      else {
        const sign = prior.positive === positive ? -1 : 1;
        adjacent[face].push([prior.face,sign]);
        adjacent[prior.face].push([face,sign]);
        edges.set(key,null);
      }
    }
  }
  if (!faces.length || adjacent.some(row => row.length!==3)) return null;
  const result = new Float32Array(faces.length*9), seen = new Int8Array(faces.length);
  let shells = 0;
  for (let i=0;i<faces.length;i++) {
    if (seen[i]) continue;
    shells++;
    const queue = [i];
    seen[i] = 1;
    let sum = 0;
    for (let j=0;j<queue.length;j++) {
      const f=queue[j];
      for (const [neighbor,sign] of adjacent[f]) {
        const expected = sign*seen[f];
        if (seen[neighbor] && seen[neighbor]!==expected) return null;
        if (!seen[neighbor]) { seen[neighbor]=expected; queue.push(neighbor); }
      }
      const [a,b,c] = faces[f];
      sum += seen[f] * determinant(xyz[a],xyz[b],xyz[c]);
    }
    if (Math.abs(sum) < epsilon**3) return null;
    for (const f of queue) {
      const [a,b,c] = faces[f], flip = sum*seen[f]<0;
      result.set(xyz[a], f*9);
      result.set(xyz[flip?c:b], f*9+3);
      result.set(xyz[flip?b:c], f*9+6);
    }
  }
  return {tris:result, shells};
}

function determinant(a,b,c) {
  return a[0]*(b[1]*c[2]-b[2]*c[1]) + a[1]*(b[2]*c[0]-b[0]*c[2]) + a[2]*(b[0]*c[1]-b[1]*c[0]);
}

// Signed tetrahedron volumes and first moments. This gives geometric properties
// of the *pressure shell*, not a mass estimate for a populated vessel.
export function solidProperties(tris) {
  let total=0,x=0,y=0,z=0;
  for (let i=0;i<tris.length;i+=9) {
    const a=tris.subarray(i,i+3), b=tris.subarray(i+3,i+6), c=tris.subarray(i+6,i+9);
    const v=determinant(a,b,c);
    total+=v;
    x+=v*(a[0]+b[0]+c[0]);
    y+=v*(a[1]+b[1]+c[1]);
    z+=v*(a[2]+b[2]+c[2]);
  }
  if (!Number.isFinite(total) || total<=0) throw new Error('No enclosed hull volume found.');
  return {volume:total/6, centroid:[x/(4*total),y/(4*total),z/(4*total)]};
}

function cross(a,b,c) { return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]); }

// Each envelope section is the convex hull of all surface/plane intersections.
// Keep prominent chines instead of blindly resampling the perimeter.
function section(samples,z) {
  samples.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  function half(from,end,step) {
    const h=[];
    for (let i=from;i!==end;i+=step) {
      const p=samples[i];
      while (h.length>=2 && cross(h.at(-2),h.at(-1),p)<=0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  }
  let polygon = half(0,samples.length,1).concat(half(samples.length-1,-1,-1));
  if (polygon.length<3) return null;
  if (polygon.length>192) {
    const keep = new Set([0]);
    for (let i=0;i<192;i++) keep.add(Math.floor(i*polygon.length/192));
    polygon = polygon.filter((_,i)=>keep.has(i));
  }
  while (polygon.length>36) {
    let least = Infinity, at = 0;
    for (let i=0;i<polygon.length;i++) {
      const area = cross(polygon.at(i-1),polygon[i],polygon[(i+1)%polygon.length]);
      if (area<least) { least=area; at=i; }
    }
    polygon.splice(at,1);
  }
  let mx=0, my=0, twiceArea=0;
  for (let i=0;i<polygon.length;i++) {
    const a = polygon[i], b = polygon[(i+1)%polygon.length];
    const d = a[0]*b[1]-a[1]*b[0];
    mx+=(a[0]+b[0])*d;
    my+=(a[1]+b[1])*d;
    twiceArea+=d;
  }
  if (twiceArea<=0) return null;
  mx/=3*twiceArea; my/=3*twiceArea;
  const dx = Math.max(...polygon.map(p=>Math.abs(p[0]-mx)));
  const dy = Math.max(...polygon.map(p=>Math.abs(p[1]-my)));
  if (!dx || !dy) return null;
  return polygon.map(([x,y])=>({pos:[x,y,z], angle:Math.atan2((y-my)/dy,(x-mx)/dx)}))
    .sort((a,b)=>a.angle-b.angle);
}

function envelope(tris,length) {
  const intervals = 46, step = length/intervals, start = -length/2;
  const stations = Array.from({length:intervals+1},(_,i)=>({
    z: start+i*step, cut: start+Math.min(intervals-.002, Math.max(.002,i))*step, points:[]
  }));
  function cutEdge(a,b) {
    if (tris[a+2]>tris[b+2]) [a,b]=[b,a];
    const za=tris[a+2], zb=tris[b+2];
    if (za===zb) return;
    const first = Math.max(0, Math.floor((za-start)/step));
    const last = Math.min(intervals, Math.ceil((zb-start)/step));
    for (let i=first;i<=last;i++) {
      const {cut,points} = stations[i];
      if (cut<za || cut>zb) continue;
      const t=(cut-za)/(zb-za);
      points.push([tris[a]+t*(tris[b]-tris[a]),tris[a+1]+t*(tris[b+1]-tris[a+1])]);
    }
  }
  for (let i=0;i<tris.length;i+=9) {
    cutEdge(i,i+3); cutEdge(i+3,i+6); cutEdge(i+6,i);
  }
  const rings = stations.map(s=>section(s.points,s.z)).filter(Boolean);
  if (rings.length<2) throw new Error('Insufficient hull sections. Verify the bow axis and select the entire outer hull.');
  const result=[];
  // Triangulate between arbitrary vertex counts by sweeping polar angle.
  // Counterclockwise fore ring edges crossed with +Z point outward.
  for (let k=1;k<rings.length;k++) {
    const a=rings[k-1], b=rings[k];
    let i=0, j=0;
    while (i<a.length || j<b.length) {
      const p=a.at(i-1).pos, q=b.at(j-1).pos;
      if ((a[i]?.angle ?? Infinity) <= (b[j]?.angle ?? Infinity))
        result.push(...p,...a[i++].pos,...q);
      else result.push(...p,...b[j++].pos,...q);
    }
  }
  const front=rings[0], back=rings.at(-1);
  for (let i=2;i<front.length;i++) result.push(...front[0].pos,...front[i].pos,...front[i-1].pos);
  for (let i=2;i<back.length;i++) result.push(...back[0].pos,...back[i-1].pos,...back[i].pos);
  return new Float32Array(result);
}

export function prepareModel(raw, {up='Y', forward='-Z', scale=1, mesh='all', mode='auto'}={}) {
  if (!['auto','exact','envelope'].includes(mode)) throw new Error('Unknown hull mode.');
  const basis = orientation(up,forward,Number(scale));
  const parts = meshesOf(raw);
  const selected = mesh==='all' ? parts : [parts[Number(mesh)]];
  if (!selected.length || !selected[0]) throw new Error('Select a visible hull mesh.');
  raw.updateMatrixWorld(true);
  const {tris,center,size} = geometryData(selected,basis);
  const sourceCount=tris.length/9;
  const warnings=[...(raw.userData.importWarnings||[])];
  const epsilon=Math.max(size.x,size.y,size.z)*1e-7;
  const check=sourceCount<=SOFT_LIMIT || mode==='exact';
  if (mode==='exact' && sourceCount>100000) throw new Error('Exact mode is limited to 100,000 faces. Select a simpler hull or Auto.');
  const shell=check ? orientShell(tris,epsilon) : null;
  if (mode==='exact' && !shell) throw new Error('Exact buoyancy needs a watertight, orientable hull. Check open or non-manifold edges.');
  const approximate=mode==='envelope' || !shell;
  const closed=check ? !!shell : null;
  let triangles;
  if (approximate) {
    if (mode!=='envelope') warnings.push(check ? 'Open or non-manifold surface.' : 'Over 4,000 triangles.');
    warnings.push('Approximate convex sections bridge gaps and recesses. Unsuitable for multihulls.');
    const proxy = orientShell(envelope(tris,size.z),epsilon);
    if (!proxy) throw new Error('Could not construct a closed envelope. Select a separate watertight hull.');
    triangles=proxy.tris;
  } else {
    triangles=shell.tris;
    if (sourceCount>SOFT_LIMIT) warnings.push('High face count may slow the simulation.');
    if (shell.shells>1) warnings.push('Multiple shells. Nested or overlapping solids count more than once.');
  }
  if (mesh==='all' && parts.length>1) warnings.push('All visible meshes contribute. Select only the watertight exterior for accurate displacement.');
  const {volume,centroid}=solidProperties(triangles);
  const group = new Group();
  const aligned = new Group();
  aligned.add(raw.clone(true));
  aligned.applyMatrix4(basis.setPosition(center.negate()));
  group.add(aligned);
  group.updateMatrixWorld(true);
  return {group,triangles,length:size.z,beam:size.x,height:size.y,volume,centroid,
    closed,warnings,approximate,sourceCount};
}
