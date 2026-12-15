// The regular trial CSV runs at 10 Hz. Retain every pilot sample, even
// between those rows, in ten-second blocks for up to an hour.
const fields=['pilot_forward_g','pilot_right_g','pilot_up_g','head_forward_g',
  'head_right_g','head_up_g','head_g','head_peak_g','neck_force_N','neck_pitch_Nm','neck_roll_Nm'];
const header=['time_s',...fields,'eye_x_m','eye_y_m','eye_z_m','head_dx_m','head_dy_m',
  'head_dz_m','neck_stiffness_pct'];
const size=600,width=header.length-1;

export class PilotLog{
  constructor(capacity=360){
    this.capacity=capacity*size;
    this.blocks=[];
    this.count=0;
  }
  add(neck,env){
    const row=this.count++%this.capacity;
    const block=this.blocks[Math.floor(row/size)]??=new Float32Array(size*width);
    let at=(row%size)*width;
    for(const key of fields)block[at++]=neck.loads[key];
    neck.eye.toArray(block,at);neck.offset.toArray(block,at+3);
    block[at+6]=100*(env.neckStiffness??1);
  }
  *chunks(){
    yield header.join(',')+'\r\n';
    const end=this.count,values=new Array(width+1);
    let rows='';
    for(let i=Math.max(0,end-this.capacity);i<end;i++){
      const row=i%this.capacity;
      const block=this.blocks[Math.floor(row/size)],offset=(row%size)*width;
      values[0]=(i/60).toFixed(6);
      for(let j=0;j<width;j++)values[j+1]=block[offset+j].toFixed(6);
      rows+=values.join(',')+'\r\n';
      if((i+1)%size===0){yield rows;rows=''}
    }
    if(rows)yield rows;
  }
}
