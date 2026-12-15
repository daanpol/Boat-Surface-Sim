// Aster's trim and soft goods are independent of the closed pressure shell.
// All dimensions are in metres in the same untrimmed hull coordinates.
const pi=Math.PI;
const span=(n,point)=>Array.from({length:n+1},(_,i)=>point(i/n,i));
const mix=(a,b,t)=>a+(b-a)*t;
const between=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));

// Hand-drawn metal letters with a forward slant. Following the local
// surface keeps the plaque proud of the curved topsides at both ends.
function badge(f,finish,face,w,h,depth) {
  const strokes=[
    [[0,0],[.46,1],[.58,1],[1,0]],[[.24,.36],[.81,.36]],
    [[2.34,.88],[2.16,1],[1.6,1],[1.4,.85],[1.4,.65],[1.59,.52],[2.18,.48],[2.36,.35],[2.36,.14],[2.18,0],[1.56,0],[1.38,.13]],
    [[2.76,1],[3.77,1]],[[3.265,1],[3.265,0]],
    [[5.09,1],[4.19,1],[4.19,0],[5.09,0]],[[4.19,.51],[4.93,.51]],
    [[5.58,0],[5.58,1],[6.36,1],[6.55,.86],[6.55,.64],[6.36,.47],[5.59,.47]],[[6.05,.47],[6.55,0]],
    [[7.35,.8],[7.62,1],[7.62,0]],
    [[8.0,.77],[8.0,.85],[8.18,1],[8.73,1],[8.92,.85],[8.92,.64],[8.0,0],[8.92,0]]
  ];
  for(const [j,stroke] of strokes.entries()){
    for(let i=1;i<stroke.length;i++){
      const [x,y]=stroke[i-1],[u,v]=stroke[i];
      const p=(a,b)=>face((a+.15*b-4.535)*w/9.07,(b-.5)*h,depth);
      const dx=(u-x)*w/9.07,dy=(v-y)*h;
      const scale=h*.068/Math.hypot(dx,dy);
      // Short overlaps close the mitres on the narrow slanted strokes.
      const corner=(a,b,end,sign)=>p(a+(end*dx-sign*dy)*scale*9.07/w,b+(end*dy+sign*dx)*scale/h);
      f.quad(j>8?finish[1]:finish[0],corner(x,y,-.6,-1),corner(x,y,-.6,1),corner(u,v,.6,1),corner(u,v,.6,-1));
    }
  }
}

// A stepped belt line, tapered cabin glass and functional-looking louvers.
// Loft each layer from its own longitudinal profile, including the polished
// reveal. The side edges remain on the flared hull instead of a flat decal.
export function topsides(f,m,frame,zs,s){
  const {navy,white,boot,silver,graphite,black,cabinGlass,champagne}=m;
  const {tube,tubeLine,ribbon,quad}=f;
  const facets=zs.map(z=>frame(z,s));
  const strip=(material,i,from=0,to=1)=>{
    const line=t=>facets.map((a,j)=>between(a[i],a[i+1],typeof t==='function'?t(zs[j]):t));
    ribbon(material,line(from),line(to),s<0);
  };
  const belt=z=>.26+.26*Math.exp(-((z+4.9)**2)/3.7)-.085*Math.exp(-((z-2.7)**2)/5.5);
  strip(boot,0);strip(boot,1);strip(navy,2);
  strip(navy,3,0,.49);strip(white,3,.49,.527);strip(navy,3,.527,.566);strip(champagne,3,.566,.587);
  strip(navy,3,.587);strip(navy,4,0,belt);
  strip(champagne,4,belt,z=>belt(z)+.037);
  strip(white,4,z=>belt(z)+.037);strip(white,5);strip(white,6);
  const sparse=facets.filter((a,j)=>!(j%2)||j===facets.length-1);
  tube(black,sparse.map(a=>a[5]),.025,8);
  tube(silver,sparse.map(a=>[a[5][0]+s*.018,a[5][1]+.006,a[5][2]]),.012,6);
  for(const z of [-6,6]) {
    const a=frame(z,s);
    for(let j=1;j<8;j++)quad(j<3?boot:j<5?navy:white,a[8],a[j-1],a[j],a[8],s*z<0);
  }
  const side=(z,t,d)=>{
    const a=frame(z,s);
    const p=between(a[4],a[5],t);
    p[0]+=s*d;
    return p;
  };
  // Slightly raked mullions with a wraparound after pane.
  const window=(t,v,d)=>{
    const z=mix(-4.53+.47*v,.49-.55*v,t);
    const curve=Math.sin(pi*t);
    const top=.88-.175*(1-t)**3-.06*t*t;
    const bottom=.58-.42*curve**.62-.26*t;
    return side(z,mix(bottom,top,v),d);
  };
  const border=(t,u,d)=>window(.004+.992*t,.016+.968*u,d);
  ribbon(black,span(28,t=>window(t,0,.011)),span(28,t=>window(t,1,.011)),s<0);
  ribbon(cabinGlass,span(28,t=>border(t,0,.018)),span(28,t=>border(t,1,.018)),s<0);
  for(const v of [0,1])tube(v?black:silver,span(28,t=>window(t,v,.018)),.009,5);
  for(const t of [0,.274,.51,.765,1]){
    const lo=window(t,0,.026),hi=window(t,1,.026);
    tubeLine(black,lo,hi,.014);
  }
  // Transom ventilation recess with opposed angled fins and warm metal lip.
  const vent=(t,v,d)=>{
    const z=mix(3.21+.53*v,4.95+.10*v,t);
    return side(z,mix(.12+.18*(1-t)**2,.82-.09*t,v),d);
  };
  const edge=(v,d)=>span(14,t=>vent(t,v,d));
  ribbon(black,edge(0,.014),edge(1,.014),s<0);
  tube(champagne,edge(0,.023),.012);
  tube(graphite,edge(1,.02),.014);
  for(let i=0;i<9;i++){
    const a=.016+i*.11;
    const l=vent(a,.07,.032),r=vent(a,.93,.032),u=vent(a+.048,.93,.054),v=vent(a+.048,.07,.054);
    quad(graphite,l,r,u,v,s<0);
    quad(navy,u,v,vent(a+.06,.07,.021),vent(a+.06,.93,.021),s<0);
    tubeLine(silver,u,v,.006);
  }
  badge(f,[navy,champagne],(x,y,d)=>{
    const z=1.98-s*x;
    const p=side(z,.551,d);
    p[1]+=y;
    return p;
  },1.28,.136,.013);
  // Side discharge fittings and polish rings just above the boot stripe.
  for(const z of [-4.78,2.77,3.01]){
    const a=frame(z,s),p=between(a[3],a[4],.82);
    for(const [mat,r,dx] of [[silver,.038,.007],[black,.027,.014]])f.cylinder(mat,[p[0]+s*dx,p[1],z],r,.013,[0,0,pi/2]);
  }
}

export function boarding(f,m){
  const {navy,graphite,white,silver,champagne,teak,black,light,caulk}=m;
  const {box,tube,tubeLine,cylinder}=f;
  // Floating fascia under the engine hatch, with an inset name panel.
  box(navy,[0,1.228,5.491],[1.904,.419,.089],.041);
  box(black,[0,1.24,5.533],[1.614,.304,.017],.008);
  box(graphite,[0,1.24,5.542],[1.554,.261,.011],.005);
  badge(f,[silver,champagne],(x,y,d)=>[x,y+1.24,5.548+d],1.27,.138,.005);
  for(const s of [-1,1]){
    box(teak[1],[s*.94,1.246,5.47],[.131,.345,.115],.022);
    box(silver,[s*.94,1.246,5.535],[.081,.213,.019],.008);
    box(black,[s*.94,1.246,5.547],[.044,.178,.009],.004);
    box(light,[s*.94,1.246,5.554],[.024,.139,.007],.003);
    for(const y of [1.115,1.381])cylinder(silver,[s*.94,y,5.532],.013,.018,[pi/2,0,0]);
    tube(silver,[[s*1.019,1.53,4.753],[s*1.016,1.63,4.83],[s*1.014,1.653,5.133],[s*1.01,1.477,5.358]],.022,8);
    tubeLine(black,[s*1.019,1.543,4.83],[s*1.011,1.543,5.255],.014);
    // Folding swim ladder lid with piano hinges and recessed pull.
    if(s<0){
      const x=-.925;
      box(caulk,[x,.966,5.78],[.414,.008,.412]);
      for(let j=-2;j<=2;j++)box(teak[(j+3)%5],[x+.079*j,.972,5.78],[.074,.008,.388]);
      for(const d of [-.126,.126])box(silver,[x+d,.978,5.58],[.071,.009,.038]);
      box(black,[x,.98,5.914],[.101,.01,.038],.004);
      box(silver,[x,.985,5.926],[.089,.01,.012],.004);
    }
    // Trim between the deck and the painted transom.
    box(silver,[s*.665,.907,6.019],[1.335,.027,.022],.008);
    box(graphite,[s*.666,.859,6.018],[1.328,.022,.018]);
    for(const x of [.292,1.096]){
      cylinder(silver,[s*x,.759,6.022],.044,.021,[pi/2,0,0]);
      cylinder(black,[s*x,.759,6.036],.032,.012,[pi/2,0,0]);
    }
    box(white,[s*1.286,.713,5.993],[.021,.163,.033],.009);
  }
}

// Rounded lofts taper in two axes. A continuous shell wraps around the
// shoulders, leaving the headrest floating above a recessed back panel.
function shell(f,material,centre,rings) {
  const ring=([y,half,girth,z,power=.62])=>span(20,t=>{
    const angle=t*pi*2;
    const rounded=a=>Math.sign(a)*Math.abs(a)**power;
    return [centre+half*rounded(Math.cos(angle)),y,z+girth*rounded(Math.sin(angle))];
  });
  const a=rings.map(ring);
  for(let i=1;i<a.length;i++)f.ribbon(material,a[i-1],a[i]);
  for(const j of [0,a.length-1]){
    const middle=[centre,rings[j][0],rings[j][3]];
    for(let k=1;k<a[j].length;k++)f.quad(material,middle,a[j][k-1],a[j][k],middle,!j);
  }
  return a;
}

export function seating(f,m){
  const {saddle,cream,navy,black,silver,graphite,champagne,piping}=m;
  const {box,tube,tubeLine,cylinder}=f;
  for(const x of [-.587,.587]) {
    cylinder(silver,[x,1.128,.858],.215,.041);
    cylinder(graphite,[x,1.17,.858],.134,.05);
    cylinder(silver,[x,1.34,.858],.079,.311);
    cylinder(black,[x,1.407,.858],.103,.174);
    cylinder(champagne,[x,1.47,.858],.108,.014);
    box(graphite,[x,1.55,.858],[.553,.103,.615],.044);
    box(saddle,[x,1.615,.81],[.641,.118,.637],.055);
    box(cream,[x,1.675,.807],[.553,.111,.641],.054);
    const outside=shell(f,navy,x,[
      [1.57,.246,.086,1.064],[1.61,.305,.123,1.069],[1.776,.329,.123,1.075],
      [1.958,.347,.126,1.109],[2.075,.324,.117,1.13],
      [2.13,.263,.093,1.146],[2.145,.223,.071,1.152]]);
    tube(champagne,outside[2],.006,5);
    tube(piping,outside[5],.007,5);
    shell(f,saddle,x,[
      [1.681,.214,.047,.967],[1.738,.242,.067,.972],
      [1.929,.232,.074,1.007],[2.085,.237,.061,1.049],[2.133,.182,.032,1.075]]);
    for(let i=0;i<5;i++){
      const y=1.758+i*.068,z=.907+i*.013;
      tube(piping,[[x-.191,y+.009,z+.024],[x,y,z-.005],[x+.191,y+.009,z+.024]],.003,4);
    }
    for(const s of [-1,1]){
      const cheek=x+.255*s;
      const layers=shell(f,cream,cheek,[
        [1.666,.055,.086,.937],[1.737,.084,.144,.939],[1.826,.08,.143,.95],
        [1.966,.085,.134,.988],[2.032,.074,.114,1.01],[2.101,.039,.065,1.046]]);
      tube(saddle,layers.map(r=>r[15]),.006,5);
      box(navy,[x+s*.326,1.797,.817],[.08,.087,.50],.039);
      box(saddle,[x+s*.326,1.84,.811],[.091,.082,.515],.04);
      cylinder(silver,[x+s*.323,1.801,1.008],.036,.111,[0,0,pi/2]);
      cylinder(graphite,[x+s*.323,1.801,1.008],.021,.117,[0,0,pi/2]);
      // Headrest rails straddle the integrated grab handle.
      cylinder(silver,[x+s*.13,2.147,1.147],.011,.133);
      tubeLine(silver,[x+s*.206,1.856,1.177],[x+s*.206,2.024,1.222],.012);
    }
    tube(silver,[[x-.209,2.022,1.179],[x-.197,2.04,1.246],[x,2.039,1.264],[x+.197,2.04,1.246],[x+.209,2.022,1.179]],.015,7);
    box(saddle,[x,2.253,1.143],[.438,.176,.173],.076,[.081,0,0]);
    box(cream,[x,2.269,1.1],[.435,.189,.169],.08,[.081,0,0]);
    box(saddle,[x,1.865,1.222],[.339,.143,.043],.02,[.158,0,0]);
    tubeLine(piping,[x-.153,1.902,1.255],[x+.153,1.902,1.255],.004);
    badge(f,[silver,champagne],(u,v,d)=>[x+u,1.996+v,1.241+d+v*.143],.26,.029,.006);
  }
}

// Roll-pleated loose squabs with a separate welt and a contrast bolster.
// The crown and end treatment differ between the fore and aft sun beds.
export function lounger(f,m,x,y,z,width,length,angle,fore){
  const {saddle,cream,piping,navy}=m;
  const {box,tube,tubeLine}=f;
  const point=(u,h,v)=>[x+u,y+h*Math.cos(angle)-v*Math.sin(angle),z+v*Math.cos(angle)+h*Math.sin(angle)];
  const pad=(material,u,h,v,a,b,c,r)=>box(material,point(u,h,v),[a,b,c],r,[angle,0,0]);
  const d=fore?1:-1;
  pad(navy,0,-.076,0,width-.004,.073,length-.014,.035);
  pad(saddle,0,-.018,0,width,.124,length,.061);
  const a=width*.379;
  for(const s of [-1,1]){
    pad(cream,s*(a+.052),.05,0,width*.217,.137,length-.05,.055);
    tube(saddle,[-.42,-.19,0,.24,.42].map(t=>point(s*(a+.033),.12-(fore?.004:0),t*length)),.004,4);
  }
  pad(cream,0,.056,0,2*a+.023,.104,length-.05,.046);
  for(let i=0;i<8;i++){
    const v=d*length*(-.405+.094*i);
    tubeLine(piping,point(-a+.034,.109,v),point(a-.034,.109,v),.0035);
  }
  const end=d*(length/2-.229);
  pad(saddle,0,.139,end,width-.052,.112,.352,.053);
  pad(cream,0,.173,end,width-.146,.115,.326,.056);
  for(const s of [-1,1]){
    tubeLine(piping,point(s*.264*width,.23,end-.108),point(s*.264*width,.23,end+.108),.004);
  }
}

export function fittings(f,m){
  const {silver,black,graphite,champagne,teak,navy,saddle,white,light}=m;
  const {box,cylinder,tube,tubeLine}=f;
  // Anchor roller, chain stopper and capstan in the stem fitting.
  box(black,[0,1.923,-5.64],[.165,.028,.565],.011);
  box(silver,[0,1.945,-5.64],[.141,.037,.532],.013);
  cylinder(black,[0,1.984,-5.46],.112,.066);
  cylinder(silver,[0,1.997,-5.46],.104,.078);
  cylinder(graphite,[0,2.035,-5.46],.08,.014);
  cylinder(silver,[0,2.044,-5.46],.032,.021);
  cylinder(black,[0,1.973,-5.898],.04,.123,[0,0,pi/2]);
  for(const s of [-1,1]){
    box(silver,[s*.066,1.965,-5.803],[.021,.067,.235],.009);
    cylinder(silver,[s*.078,1.97,-5.898],.018,.016,[0,0,pi/2]);
    for(const z of [-4.805,-4.002]){
      cylinder(silver,[s*.393,1.902-.064*(z+4.4),z],.025,.014,[.066,0,0]);
      cylinder(black,[s*.393,1.91-.064*(z+4.4),z],.011,.008,[.066,0,0]);
    }
    // Hatch stays, catches and flush channels.
    box(silver,[s*.102,1.869,-4.063],[.104,.021,.046],.01,[.066,0,0]);
    tubeLine(black,[s*.443,1.925,-4.77],[s*.443,1.876,-4.022],.008);
    // Raised arm rests, inset side liners and stereo grilles.
    box(navy,[s*1.173,1.324,2.551],[.046,.319,1.88],.021);
    box(saddle,[s*1.158,1.52,2.639],[.111,.087,1.468],.041);
    tubeLine(champagne,[s*1.133,1.398,1.975],[s*1.133,1.398,3.257],.006);
    for(const z of [.66,2.39,4.12]){
      cylinder(graphite,[s*1.14,1.326,z],.085,.024,[0,0,pi/2]);
      cylinder(silver,[s*1.13,1.326,z],.077,.018,[0,0,pi/2]);
      cylinder(black,[s*1.119,1.326,z],.069,.016,[0,0,pi/2]);
      for(let j=0;j<6;j++){
        const a=pi*j/3;
        tubeLine(silver,[s*1.111,1.326,z],[s*1.111,1.326+.07*Math.sin(a),z+.07*Math.cos(a)],.0035);
      }
      cylinder(graphite,[s*1.11,1.326,z],.027,.017,[0,0,pi/2]);
    }
    // Wraparound corner of the rear bench with a turned handhold.
    box(navy,[s*1.029,1.525,2.944],[.161,.469,.724],.075);
    box(saddle,[s*1.033,1.742,2.92],[.156,.136,.689],.067);
    tube(silver,[[s*1.104,1.48,2.821],[s*1.172,1.487,2.83],[s*1.178,1.49,3.024],[s*1.1,1.479,3.058]],.013);
  }
  // Fold-down picnic table, bookmatched leaves, border and pedestal.
  box(navy,[-.42,1.688,2.066],[.94,.054,.525],.021);
  for(const x of [-.79,-.063]){
    box(graphite,[x,1.708,2.066],[.068,.064,.62],.018);
    box(champagne,[x,1.735,2.066],[.052,.041,.617],.013);
  }
  for(const i of [-1,1]){
    box(teak[4],[-.42,1.777,2.066+i*.274],[.981,.008,.024]);
    box(teak[4],[-.42+i*.493,1.777,2.066],[.021,.008,.564]);
  }
  for(const y of [1.209,1.585]){
    cylinder(graphite,[-.42,y,2.066],.072,.066);
    cylinder(champagne,[-.42,y+.026,2.066],.073,.011);
  }
  // Access hatch, courtesy lighting and hand pull below the helm.
  box(navy,[.596,1.386,-.086],[.843,.489,.036],.017);
  box(graphite,[.596,1.394,-.067],[.801,.44,.024],.011);
  box(black,[.596,1.578,-.046],[.181,.065,.028],.011);
  box(silver,[.596,1.586,-.029],[.164,.019,.013],.005);
  box(white,[.588,1.15,.016],[.816,.125,.217],.038);
  box(teak[3],[.588,1.219,.019],[.781,.017,.19],.008);
  box(light,[.588,1.159,.123],[.426,.016,.006],.0025);
}
