// Vector strokes drawn directly on the flared hull and cambered deck.
// Local coordinates run from the left baseline to the top right of a
// letter. The contrasting keyline and face sit on separate paint layers.
const glyphs={
  A:[[0,0,.4,1,.6,1,1,0],[.15,.36,.85,.36]],
  C:[[1,.8,.82,1,.18,1,0,.8,0,.2,.18,0,.82,0,1,.2]],
  E:[[1,1,0,1,0,0,1,0],[0,.51,.84,.51]],
  F:[[0,0,0,1,1,1],[0,.51,.84,.51]],
  H:[[0,1,0,0],[1,1,1,0],[0,.5,1,.5]],
  I:[[.5,1,.5,0]],
  M:[[0,0,0,1,.5,.38,1,1,1,0]],
  O:[[.19,1,.81,1,1,.79,1,.21,.81,0,.19,0,0,.21,0,.79,.19,1,.36,1]],
  P:[[0,0,0,1,.82,1,1,.83,1,.66,.82,.49,0,.49]],
  R:[[0,0,0,1,.82,1,1,.83,1,.67,.82,.51,0,.51],[.48,.51,1,0]],
  S:[[.98,.84,.82,1,.18,1,0,.82,0,.67,.14,.56,.86,.46,1,.34,1,.18,.82,0,.17,0,0,.14]],
  T:[[-.06,1,1.06,1],[.5,1,.5,0]],
  V:[[0,1,.43,0,.57,0,1,1]],
  W:[[0,1,.21,0,.5,.6,.79,0,1,1]],
  X:[[0,1,1,0],[1,1,0,0]],
  1:[[.1,.68,.67,1,.67,0],[.25,0,.99,0]],
  3:[[0,.87,.13,1,.82,1,1,.83,1,.66,.84,.52,.33,.52],[.84,.52,1,.35,1,.17,.81,0,.12,0,0,.11]],
  6:[[1,.89,.87,1,.24,1,0,.75,0,.19,.19,0,.81,0,1,.19,1,.39,.83,.56,.22,.56,0,.43]],
  8:[[.19,.51,0,.68,0,.85,.18,1,.82,1,1,.85,1,.68,.81,.51,.19,.51,0,.34,0,.17,.18,0,.82,0,1,.17,1,.34,.81,.51]],
  9:[[0,.12,.15,0,.76,0,1,.25,1,.81,.81,1,.19,1,0,.81,0,.61,.17,.44,.78,.44,1,.57]],
  ' ':[]
};

export function sign(quad,material,label,width,height,point,weight=.165,slant=.24){
  const step=width/(label.length*1.48-.48);
  for(let i=0;i<label.length;i++){
    const x0=i*step*1.48-.5*width;
    for(const pen of glyphs[label[i]]){
      const offset=[],len=pen.length;
      for(let j=2;j<len;j+=2){
        const x=pen[j]-pen[j-2],y=pen[j+1]-pen[j-1];
        const w=.5*weight/Math.hypot(x,y);
        offset.push([-w*y,w*x]);
      }
      const at=(j,s)=>{
        const a=offset[Math.max(0,j/2-1)],b=offset[Math.min(offset.length-1,j/2)];
        const w=s/Math.max(.70,1+4*(a[0]*b[0]+a[1]*b[1])/(weight*weight));
        const y=pen[j+1]-.5+w*(a[1]+b[1]);
        const x=pen[j]+w*(a[0]+b[0]);
        return point(x0+step*(x+slant*y),height*y);
      };
      for(let j=2;j<len;j+=2)quad(material,at(j-2,-1),at(j,-1),at(j,1),at(j-2,1));
    }
  }
}

// A raised, hand-drawn script for the runabout. Curved round wire catches
// specular highlights as the transom swings through the sun.
const script=[
  [[0,.5],[.36,.91],[.95,1.03],[1.36,.96],[1.28,.72],[.87,.55],[.42,.51],[.76,.48],[1.06,.17],[1.29,.046],[1.52,.23]],
  [[.82,.91],[.63,.65],[.28,.12],[.08,.04],[.18,.21]],
  [[1.75,.56],[1.48,.15],[1.52,.06],[1.69,.13],[2.12,.5],[1.99,.23],[2.03,.06],[2.24,.19],[2.58,.56],[2.54,.41],[2.75,.37]],
  [[1.85,.78],[1.89,.84]],
  [[3.31,.49],[3.16,.54],[2.87,.44],[2.59,.18],[2.63,.06],[2.85,.11],[3.35,.53],[3.09,.16],[3.16,.05],[3.41,.14],[3.88,.45]],
  [[.46,-.085],[1.87,-.13],[3.68,-.06],[4.07,.017]]
];

export function cursive(tube,mat,point,height){
  for(const path of script)tube(mat,path.map(([x,y])=>point((x-2)*height,(y-.43)*height)),height*.042,6);
}
