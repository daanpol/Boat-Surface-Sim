// Which screen is up, what lies under it, and what the simulator does meanwhile.
//
// menu    the screen takes the keys and the pad, the boat gets none
// run     the simulation goes on behind it
// draw    the 3D picture is visible, at least in part
// stage   the camera shows the boat instead of the trial
export const traits={
  boot:{menu:true},
  title:{menu:true,run:true,draw:true,stage:'title'},
  events:{menu:true},
  boats:{menu:true,run:true,draw:true,stage:'boats'},
  loading:{menu:true},
  race:{run:true,draw:true},
  pause:{menu:true,draw:true,stage:'paused'},
  results:{menu:true},
  replay:{menu:true,draw:true},
  workshop:{run:true,draw:true},
  settings:{menu:true,draw:true}
};
export class Flow{
  constructor(onChange=()=>{}){this.stack=[{id:'boot'}];this.onChange=onChange}
  get top(){return this.stack.at(-1)}
  get screen(){return this.top.id}
  get trait(){return traits[this.screen]}
  // The screen below, if any: settings behave like the screen they cover.
  get under(){return this.stack.at(-2)?.id}
  has(id){return this.stack.some(s=>s.id===id)}
  #to(stack,way){
    const from=this.screen;
    this.stack=stack;
    this.onChange(this.screen,from,this.top.params??{},way);
  }
  // One screen exists once: opening it again goes back to it.
  open(id,params){
    if(!traits[id])throw Error('Unknown screen '+id);
    const at=this.stack.findIndex(s=>s.id===id);
    this.#to([...(at<0?this.stack:this.stack.slice(0,at)),{id,params}],'in');
  }
  back(){
    if(this.stack.length<2)return false;
    this.#to(this.stack.slice(0,-1),'out');
    return true;
  }
  // A new start: these screens and nothing else, the last one on top.
  start(...ids){this.#to(ids.map(id=>typeof id==='string'?{id}:id),'cut')}
}
