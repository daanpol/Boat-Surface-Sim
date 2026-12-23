// How each boat sounds from within: the shell around the crew, the panels
// that ring when the sea hits them, and what lies loose aboard. Dimensions
// are typical for the class, the ringing follows from plate theory.

// Skin materials: modulus Pa, density kg/m3, damping ratio in the water, and
// the low part of a blow: pitch and length against a glass hull, sharpness.

const skins={
  glass:{E:14e9,rho:1700,damping:.034,blow:[1,1,1]},
  sandwich:{E:9e9,rho:700,damping:.03,blow:[1.08,1,.95]},
  carbon:{E:45e9,rho:620,damping:.016,blow:[1.22,1.05,1.15]},
  mahogany:{E:10.5e9,rho:560,damping:.05,blow:[1.35,.55,.62]}
};
// Small things: [grip g, bounce, loudness, [[Hz, seconds, gain, balance]...]]
const things={
  latch:[.55,.42,.10,[[1840,.05,.8,-.3],[3120,.035,.6,-.2],[5230,.02,.35,-.3]]],
  buckle:[.12,.5,.075,[[2610,.045,.7,.35],[4370,.03,.6,.3],[7100,.018,.4,.4]]],
  bottle:[.2,.46,.085,[[1460,.12,.8,.4],[3790,.09,.6,.5],[6420,.05,.4,.4]]],
  lid:[.35,.3,.17,[[310,.06,.9,.2],[720,.045,.7,.1],[1530,.03,.4,.25]]],
  chain:[.05,.34,.07,[[3350,.05,.5,0],[5480,.04,.6,-.1],[8260,.03,.6,.1]]],
  crockery:[.25,.38,.07,[[1990,.09,.7,-.5],[2870,.08,.6,-.4],[5150,.05,.45,-.5]]],
  plank:[.75,.2,.13,[[395,.03,.8,-.2],[910,.02,.7,.15],[1780,.012,.4,-.1]]],
  chrome:[.18,.5,.045,[[2140,.09,.7,.35],[4630,.07,.6,-.3],[7650,.04,.5,.3]]],
  plastic:[.1,.35,.08,[[840,.022,.8,.3],[1690,.016,.6,.2],[2980,.012,.4,.3]]]
};
// shell: bare (no screen), screen (low windscreen), canopy (closed).
// skin, panel [length, width, thickness] of the bottom in metres.
// cover: loss in dB and corner in Hz between engine block and crew.
const boats={
  aster:{shell:'screen',shelter:.42,skin:'sandwich',panel:[1.1,.55,.034],box:[2.9,1.5,3.1],cover:[24,420],loose:['crockery','lid','chain']},
  warpath:{shell:'bare',helmet:1,skin:'glass',panel:[.95,.42,.016],box:[2,1.1,2.2],cover:[17,900],loose:['latch','lid','chain']},
  b24:{shell:'canopy',helmet:1,skin:'sandwich',panel:[.8,.36,.026],box:[1.55,.82,1.9],cover:[15,800],loose:['buckle','latch']},
  aquarama:{shell:'screen',shelter:.55,calm:12.9,planks:1,skin:'mahogany',panel:[.62,.3,.022],box:[2.2,.95,2],cover:[19,650],loose:['plank','chrome','bottle']},
  sport:{shell:'screen',shelter:.5,skin:'glass',panel:[.8,.38,.009],box:[2.1,1,2.4],cover:[9,2600],loose:['plastic','lid']},
  pwc:{shell:'bare',helmet:1,skin:'glass',panel:[.55,.3,.006],box:[.9,.5,1.2],cover:[13,1100],loose:['plastic']},
  offshore:{shell:'screen',shelter:.6,skin:'glass',panel:[.95,.4,.017],box:[2,1,2.1],cover:[17,850],loose:['latch','lid']},
  cat:{shell:'screen',shelter:.56,skin:'carbon',panel:[.95,.42,.021],box:[2.4,.95,2.3],cover:[10,2600],loose:['buckle','latch']},
  unlimited:{shell:'canopy',helmet:1,mask:true,skin:'carbon',panel:[.9,.45,.026],box:[.92,.86,1.7],cover:[13,1300],loose:['buckle','latch']},
  geico:{shell:'canopy',helmet:1,mask:true,skin:'carbon',panel:[1.05,.5,.034],box:[1.7,.95,2.1],cover:[13,1000],loose:['buckle','latch']},
  cat500:{shell:'canopy',helmet:1,mask:true,skin:'carbon',panel:[.95,.44,.026],box:[1.7,.9,2],cover:[15,1500],loose:['buckle','latch']},
  vector:{shell:'canopy',helmet:1,mask:true,skin:'sandwich',panel:[.9,.4,.032],box:[1.6,.95,2.1],cover:[13,900],loose:['buckle','latch','lid']},
  f1:{shell:'canopy',helmet:1,mask:true,skin:'carbon',panel:[.55,.34,.013],box:[.74,.72,1.45],cover:[12,1500],loose:['buckle','plastic']}
};
const other={shell:'screen',shelter:.5,skin:'glass',panel:[.8,.4,.012],box:[2.2,1.1,2.4],cover:[14,1100],loose:['lid','latch']};

export function helmOf(boat){
  const id=boat?.isAster?'aster':boat?.fleetId;
  return {helmet:0,mask:false,shelter:0,...(boats[id]??other)};
}

// Clamped to simply supported plate between frames, lowered by the water it
// has to move. m and n count half waves along and across the panel.
export function panelModes({skin,panel:[a,b,h]},count=11){
  const {E,rho,damping}=skins[skin];
  const D=E*h**3/(12*(1-.3*.3)),mass=rho*h,list=[];
  for(let m=1;m<=5;m++)for(let n=1;n<=3;n++){
    const k=Math.PI*Math.hypot(m/a,n/b);
    const water=1025/k;              // added mass of deep water on one side
    const hz=k*k*Math.sqrt(D/(mass+.55*water))/(2*Math.PI)*1.35;
    list.push({hz,t60:Math.min(.3,6.91/(2*Math.PI*hz*damping)),m,n});
  }
  return list.filter(v=>v.hz<4200).sort((p,q)=>p.hz-q.hz).slice(0,count);
}

const clampHz=f=>Math.max(30,Math.min(95,f));

// Everything the audio thread needs to know about one boat.
export function hullSound(boat){
  const helm=helmOf(boat),length=boat?.length??8,modes=panelModes(helm);
  const first=modes[0].hz,side=i=>[-.25,.3,-.1,.15,-.4,.45][i%6];
  // Two neighbouring bays differ a little, otherwise the bottom would sing.
  const ring=modes.flatMap(({hz,t60,m,n},i)=>{
    const g=.105/(1+.32*i)/(m*n%2?1:1.7);
    return [[hz,t60,g,side(i)],[hz*1.137,t60*.8,g*.7,-side(i+1)]];
  });
  // The whole hull as a beam, more felt than heard.
  const beam=Math.min(110,360/length);
  ring.push([beam,.32,.16,0],[beam*2.62,.2,.09,.1]);
  const mounts=[[beam*1.2,.12,.5,0],[first*.8,.08,.5,-.15],[first*1.45,.06,.42,.2],[first*2.3,.045,.3,-.25],[first*3.6,.03,.2,.3],[first*5.2,.022,.12,-.1]];
  const [pitch,last,sharp]=skins[helm.skin].blow;
  return {
    blow:{hz:clampHz(520/(length+2.2)*pitch),length:last,sharp},
    modes:ring,mounts,size:length,loose:helm.loose.map(k=>things[k]),
    room:{box:helm.box,decay:helm.shell==='canopy'?.13:.055,damp:helm.shell==='canopy'?2600:5200}
  };
}
