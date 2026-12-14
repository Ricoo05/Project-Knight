// The reach multiplier changes the fingertip travel needed to span the primary monitor.
// All distances are normalized. 60 Hz output is independent of the camera sample rate.
export const REACH=[1,1.4,1.75,2.25,2.75,3.5,4.25,5];
export const DEFAULT_REACH=3.5;
const clamp=n=>Math.max(0,Math.min(1,n));
const distance=(dx,dy)=>Math.hypot(dx,dy*.5625);
export class Pointer {
  constructor(send){
    this.send=send;
    this.setReach(DEFAULT_REACH);
  }
  setReach(value){
    this.reach=REACH.includes(value)?value:DEFAULT_REACH;
    this.width=.68/this.reach;
    this.height=.59/this.reach;this.centerY=.34;
    this.reset();
  }
  // Return unclipped coordinates so dragging past an edge keeps the correct offset.
  map(tip){
    return {x:.5+(.50-tip.x)/this.width, y:.5+(tip.y-this.centerY)/this.height};
  }
  reset(){
    this.position=null;
    this.halt();
  }
  halt(){
    this.sample=null;
    this.ramp=null;
    this.filtered=null;
    this.velocity={x:0,y:0};
  }
  push(x,y,t){
    if(!Number.isFinite(x+y+t))return;
    x=clamp(x);y=clamp(y);
    const prior=this.sample;
    const elapsed=prior?t-prior.t:Infinity;
    this.sample={x,y,t};
    if(!prior||!this.position||elapsed>145||elapsed<=0){
      this.filtered={x,y};
      this.velocity={x:0,y:0};
      this.ramp=null;
      this.output(x,y);
      return;
    }
    const f=this.filtered;
    const dx=x-f.x,dy=y-f.y;
    const dist=distance(dx,dy);
    // Soften only sub-pixel tremor and fine adjustments. Larger movement catches up in one frame.
    const strength=clamp((dist-.0014)/.014);
    const alpha=1-Math.pow(1-(.405+.585*strength),Math.min(1.32,elapsed/25));
    if(x===0||x===1)f.x=x;
    else if(dist>.00083)f.x+=dx*alpha;
    if(y===0||y===1)f.y=y;
    else if(dist>.00083)f.y+=dy*alpha;

    // Only carry momentum between consecutive samples that agree on the direction.
    const vx=(x-prior.x)/elapsed,vy=(y-prior.y)/elapsed;
    const speed=distance(vx,vy);
    const alignment=(vx*this.velocity.x+vy*this.velocity.y*.3164)/(speed*distance(this.velocity.x,this.velocity.y)+1e-12);
    this.velocity={x:vx,y:vy};
    const coast=clamp((alignment-.7)/.28)*clamp((speed-.00025)/.0007)*Math.min(15,elapsed*.27,.014/(speed+1e-9));
    const first=elapsed<23?1:elapsed<45?.91:.86;
    const duration=Math.min(18,elapsed*.48);
    const from=this.position;
    const px=(x===0||x===1)?x:from.x+(f.x-from.x)*first;
    const py=(y===0||y===1)?y:from.y+(f.y-from.y)*first;
    this.ramp={t,duration,px,py,x:f.x,y:f.y,cx:clamp(f.x+vx*coast),cy:clamp(f.y+vy*coast),extra:coast};
    this.output(px,py);
  }
  tick(t){
    const r=this.ramp;
    if(!r||t<=r.t)return;
    const age=t-r.t;
    if(age>110){this.halt();return;}
    const u=clamp(age/r.duration);
    const v=r.extra?clamp((age-r.duration)/r.extra):0;
    this.output(r.px+(r.x-r.px)*u+(r.cx-r.x)*v,r.py+(r.y-r.py)*u+(r.cy-r.y)*v);
    if(u===1&&(!r.extra||v===1))this.ramp=null;
  }
  output(x,y){
    const old=this.position;
    if(old&&Math.abs(old.x-x)<.00019&&Math.abs(old.y-y)<.00032&&x>0&&x<1&&y>0&&y<1)return;
    if(old&&x===old.x&&y===old.y)return;
    this.position={x,y};
    this.send('move',{x,y});
  }
}
