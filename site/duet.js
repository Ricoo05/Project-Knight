import {classify} from './gestures.js';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// MediaPipe may exchange result indices every frame. Prefer the nearest wrist and consistent side.
export class Hands{
  previous=[];
  last=-1000;
  order(hands,t){
    if(!hands.length)return [];
    const prior=this.previous[0];
    const cost=(h,p)=>p?dist(h.points[0],p.points[0])+.12*(p.side!==h.side):0;
    if(hands.length===2&&prior&&t-this.last<230){
      const b=this.previous[1];
      if(cost(hands[1],prior)+cost(hands[0],b)<cost(hands[0],prior)+cost(hands[1],b))hands.reverse();
    }
    this.last=t;this.previous=hands;
    return hands;
  }
}
export class Duet{
  constructor(send){this.send=send;this.reset()}
  reset(){this.last=0;this.since=0;this.anchor=null;this.step=0;this.event=''}
  update(hands,t,armed,poses=hands.map(h=>classify(h.world))){
    if(t-this.last>230)this.reset();
    this.last=t;
    const open=poses.every(p=>p.open);
    const fist=poses.some(p=>p.fist);
    const action=fist&&armed?'off':open?'lab':'';
    const stats={label:'Two hands',progress:0,flex:poses[0].flex,energy:0};
    if(action!==this.event){this.since=t;this.event=action}
    if(action){
      stats.label=fist?'Stopping control':'Opening lab';
      stats.progress=Math.min(1,(t-this.since)/(fist?720:1400));
      if(stats.progress>=1){this.send(action);this.reset()}
    }
    if(armed&&!action&&poses.every(p=>p.left<(this.anchor===null?.3:.42))){
      const a=hands[0].points[8],b=hands[1].points[8];
      const gap=Math.hypot((a.x-b.x)*hands[0].aspect,a.y-b.y);
      this.anchor??=gap;
      const d=gap-this.anchor;
      if(Math.abs(d)>.052&&t-this.step>90){
        this.send('zoom',{dir:Math.sign(d)});this.anchor=gap;this.step=t;
      }
      stats.label='Zoom';stats.energy=.83;
    }else this.anchor=null;
    return stats;
  }
}
