// A small WebAssembly assembler for the numerical kernels. A kernel is written
// in JavaScript beside the code that calls it and assembled when the page
// starts, so it needs no compiler, no build step and no binary in the
// repository. Opcodes follow the WebAssembly 2.0 specification, section 5.4.
//
// An expression is a nested array of bytes. Operands can be expressions, local
// variables or plain numbers, which become constants of the expected type.
const types={i32:0x7f,f64:0x7c,f32:0x7d,f32x4:0x7b,f64x2:0x7b,i32x4:0x7b};

const unsigned=n=>{
  const out=[];
  do{const b=n&127;n>>>=7;out.push(n?b|128:b)}while(n);
  return out;
};
const signed=n=>{
  const out=[];
  for(;;){
    const b=n&127;n>>=7;
    if((n===0&&!(b&64))||(n===-1&&(b&64))){out.push(b);return out}
    out.push(b|128);
  }
};
const raw=(Type,...values)=>[...new Uint8Array(Type.from(values).buffer)];
class Local{constructor(index,type){this.index=index;this.type=type}}

const constants={
  i32:x=>[0x41,signed(x|0)],
  f32:x=>[0x43,raw(Float32Array,x)],
  f64:x=>[0x44,raw(Float64Array,x)],
  f32x4:x=>[0xfd,12,raw(Float32Array,x,x,x,x)],
  f64x2:x=>[0xfd,12,raw(Float64Array,x,x)],
  i32x4:x=>[0xfd,12,raw(Int32Array,x,x,x,x)]
};
function use(x,shape){
  if(x instanceof Local)return [0x20,unsigned(x.index)];
  if(typeof x==='number')return constants[shape](x);
  if(!Array.isArray(x))throw TypeError('Expected an operand of type '+shape);
  return x;
}
// Each family lists its instructions as name: [opcode, operand shapes...].
// Without shapes the instruction takes two operands of the family.
const family=(prefix,shape,list)=>Object.fromEntries(Object.entries(list).map(([name,[code,...given]])=>{
  const shapes=given.length?given:[shape,shape];
  return [name,(...args)=>{
    if(args.length!==shapes.length)throw TypeError(name+' takes '+shapes.length+' operands');
    return [args.map((a,i)=>use(a,shapes[i])),prefix,prefix.length?unsigned(code):code];
  }];
}));

export const i32=family([],'i32',{add:[0x6a],sub:[0x6b],mul:[0x6c],and:[0x71],or:[0x72],shl:[0x74],shr:[0x75],
  eqz:[0x45,'i32'],eq:[0x46],ne:[0x47],lt:[0x48],gt:[0x4a],le:[0x4c],ge:[0x4e]});
export const f64=family([],'f64',{add:[0xa0],sub:[0xa1],mul:[0xa2],div:[0xa3],lt:[0x63],gt:[0x64]});
export const f64x2=family([0xfd],'f64x2',{splat:[20,'f64'],lt:[73],gt:[74],
  abs:[236,'f64x2'],sqrt:[239,'f64x2'],add:[240],sub:[241],mul:[242],div:[243],floor:[117,'f64x2']});
export const f32x4=family([0xfd],'f32x4',{splat:[19,'f32'],lt:[67],gt:[68],
  abs:[224,'f32x4'],neg:[225,'f32x4'],add:[228],sub:[229],mul:[230],div:[231],min:[232],max:[233],pmin:[234],pmax:[235]});
export const i32x4=family([0xfd],'i32x4',{and:[78],add:[174],shl:[171,'i32x4','i32'],truncate:[252,'f64x2'],eq:[55]});
export const v128=family([0xfd],'i32x4',{and:[78],andnot:[79],or:[80],xor:[81],not:[77,'i32x4'],allTrue64:[195,'i32x4'],anyTrue:[83,'i32x4']});
// Bits of a where the mask is set, bits of b elsewhere.
v128.select=(a,b,mask)=>[use(a),use(b),use(mask),0xfd,82];
i32x4.lane=(x,n)=>[use(x),0xfd,27,n];
f32x4.lane=(x,n)=>[use(x),0xfd,31,n];
f64x2.lane=(x,n)=>[use(x),0xfd,33,n];
// Lanes of a are 0–3 and those of b are 4–7 (32 bit) or 0–1 and 2–3 (64 bit).
const shuffle=(a,b,bytes)=>[use(a),use(b),0xfd,13,bytes];
f32x4.shuffle=(a,b,...lanes)=>shuffle(a,b,lanes.flatMap(n=>[0,1,2,3].map(k=>4*n+k)));
f64x2.shuffle=(a,b,...lanes)=>shuffle(a,b,lanes.flatMap(n=>[0,1,2,3,4,5,6,7].map(k=>8*n+k)));

// address, constant byte offset
const memory=(prefix,code,align)=>(at,offset=0)=>[use(at,'i32'),prefix,code,align,unsigned(offset)];
const storage=(prefix,code,align,shape)=>(at,value,offset=0)=>[use(at,'i32'),use(value,shape),prefix,code,align,unsigned(offset)];
i32.load=memory([],0x28,2);
f64.load=memory([],0x2b,3);
f64x2.load1=memory([0xfd],10,3);      // one double in both lanes
f32x4.load1=memory([0xfd],9,2);       // one float in all lanes
v128.load=memory([0xfd],0,2);
v128.load64=memory([0xfd],93,2);      // two floats, upper half zero
v128.store=storage([0xfd],11,2);
v128.store64=(at,value,lane,offset=0)=>[use(at,'i32'),use(value),0xfd,91,2,unsigned(offset),lane];

// Statements of one function, in order.
class Body{
  constructor(count){this.first=count;this.locals=[];this.code=[]}
  let(type,value){
    const local=new Local(this.first+this.locals.length,type);
    this.locals.push(types[type]);
    if(value!==undefined)this.set(local,value);
    return local;
  }
  set(local,value){this.code.push(use(value,local.type),0x21,unsigned(local.index))}
  do(...statements){this.code.push(statements)}
  // Runs at least once. Continues while the returned condition holds.
  loop(run){
    this.code.push(0x03,0x40);
    const again=run();
    this.code.push(use(again,'i32'),0x0d,0,0x0b);
  }
  // for(i=from;i<to;i+=step), with at least one turn.
  count(i,from,to,step,run){
    this.set(i,from);
    this.loop(()=>{run();this.set(i,i32.add(i,step));return i32.lt(i,to)});
  }
  if(condition,yes,no){
    this.code.push(use(condition,'i32'),0x04,0x40);
    yes();
    if(no){this.code.push(0x05);no()}
    this.code.push(0x0b);
  }
  fill(at,bytes){this.code.push(use(at,'i32'),constants.i32(0),use(bytes,'i32'),0xfc,11,0)}
  copy(to,from,bytes){this.code.push(use(to,'i32'),use(from,'i32'),use(bytes,'i32'),0xfc,10,0,0)}
}

const section=(id,bytes)=>[id,...unsigned(bytes.length),...bytes];
const vector=items=>[...unsigned(items.length),...items.flat(Infinity)];
const text=s=>[...unsigned(s.length),...new TextEncoder().encode(s)];

// kernels: {name:[parameter types, (body,...parameters)=>{…}]}. No function
// returns a value, results go through the exported memory.
export function assemble(kernels,pages){
  const list=Object.entries(kernels).map(([name,[parameters,write]])=>{
    const body=new Body(parameters.length);
    write(body,...parameters.map((type,i)=>new Local(i,type)));
    const code=[vector(body.locals.map(t=>[1,t])),body.code,0x0b].flat(Infinity);
    if(!code.every(Number.isInteger))throw TypeError('An operand of '+name+' was not encoded');
    return {name,parameters,code};
  });
  return Uint8Array.from([0,0x61,0x73,0x6d,1,0,0,0,
    ...section(1,vector(list.map(f=>[0x60,vector(f.parameters.map(t=>types[t])),0]))),
    ...section(3,vector(list.map((f,i)=>unsigned(i)))),
    ...section(5,[1,0,...unsigned(pages)]),
    ...section(7,vector([[text('memory'),2,0],...list.map((f,i)=>[text(f.name),0,unsigned(i)])])),
    ...section(10,vector(list.map(f=>[unsigned(f.code.length),f.code])))]);
}

// Null where the browser has no WebAssembly SIMD or forbids it. Every caller
// keeps a JavaScript version that computes the same numbers.
const programs=new Map();
export function instantiate(key,kernels,pages){
  try{
    // The kernels of one key are compiled once. Each owner has its own memory.
    if(!programs.has(key))programs.set(key,new WebAssembly.Module(assemble(kernels,pages)));
    return new WebAssembly.Instance(programs.get(key)).exports;
  }catch{return null}
}
