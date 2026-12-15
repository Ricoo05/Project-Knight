import {classify} from './gestures.js';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// An idle second palm must not interrupt a click in progress.
export function pointerHand(list,owner){
  if(list.length===1)return list[0];
  if(list.some(h=>h.pose.tucked))return null;
  const engaged=list.filter(({pose:c})=>!c.open&&(c.point||c.left<.49||c.two||c.three));
  if(engaged.length===1)return engaged[0];
  if(!engaged.length&&!list.every(h=>h.pose.open))return list.find(h=>h.side===owner);
  return null;
}
// Associate detections by predicted palm motion and shape, even through a swap
// of detector indices. Only visual() can return extrapolated coordinates.
const base=[0,5,9,13,17];
const opposite=s=>s==='Left'?'Right':'Left';
const velocity=v=>Math.max(-.003,Math.min(.003,v));
function score(track,h,t){
  if(!track)return .19;
  const dt=Math.min(95,t-track.t);
  let error=0;
  for(const i of base){
    const a=track.h.points[i],b=h.points[i];
    error+=Math.hypot(a.x+track.vx*dt-b.x,a.y+track.vy*dt-b.y);
  }
  // The knuckle axis can distinguish coincident wrists with a noisy side label.
  const p=track.h.points,q=h.points;
  const shape=Math.hypot((p[5].x-p[17].x)-(q[5].x-q[17].x),
    (p[5].y-p[17].y)-(q[5].y-q[17].y));
  return error/base.length+Math.min(.065,shape*.37)+(track.side===h.side?0:.033);
}
function observe(old,h,t,side){
  const dt=old?t-old.t:0;
  let vx=0,vy=0;
  if(dt>4&&dt<120){
    for(const i of base){
      vx+=h.points[i].x-old.h.points[i].x;
      vy+=h.points[i].y-old.h.points[i].y;
    }
    vx=.74*velocity(vx/(dt*base.length))+.26*old.vx;
    vy=.74*velocity(vy/(dt*base.length))+.26*old.vy;
  }
  return {h:h.side===side?h:{...h,side},side,t,vx,vy};
}
export class Hands{
  tracks=[];
  reset(){this.tracks=[];this.blocked=false}
  order(hands,t){
    const tracks=this.tracks=this.tracks.filter(k=>t-k.t<340);
    this.blocked=false;
    if(!hands.length)return [];
    let [a,b]=hands;
    if(b){
      const [u,v]=tracks;
      if(score(u,b,t)+score(v,a,t)<score(u,a,t)+score(v,b,t))[a,b]=[b,a];
      const side=u?.side||a.side;
      tracks[0]=observe(u,a,t,side);tracks[1]=observe(v,b,t,opposite(side));
      this.blocked=dist(a.points[0],b.points[0])<.066&&dist(a.points[9],b.points[9])<.074;
      return tracks.map(k=>k.h);
    }
    let i=tracks.length===2&&score(tracks[1],a,t)<score(tracks[0],a,t)?1:0;
    const old=tracks[i];
    let side=old?.side||a.side;
    const mismatch=old&&side!==a.side?(old.mismatch||0)+1:0;
    if(tracks.length<2&&mismatch>=4)side=a.side;
    const fresh=observe(old,a,t,side);
    fresh.mismatch=mismatch;
    tracks[i]=fresh;
    if(tracks.length===2){
      const missing=tracks[1-i];
      // Preserve a hidden hand only near a crossing. When a separated hand
      // drops out, the remaining hand can keep pointing without a 195 ms stop.
      const close=dist(a.points[9],missing.h.points[9])<.20||
        dist(a.points[0],missing.h.points[0])<.18;
      if(!close||t-missing.t>195)this.tracks=[fresh];
      else this.blocked=true;
    }
    return [fresh.h];
  }
  visual(t){
    return this.tracks.filter(k=>t-k.t<=195).map(k=>{
      const age=t-k.t;
      if(!age)return k.h;
      const coast=55*(1-Math.exp(-age/55));
      return {...k.h,estimated:true,expires:k.t+195,
        points:k.h.points.map(p=>({...p,x:p.x+coast*k.vx,y:p.y+coast*k.vy}))};
    });
  }
}
export class Duet{
  constructor(send){this.send=send;this.reset()}
  reset(){this.last=0;this.since=0;this.anchor=null;this.step=0;this.event=''}
  update(hands,t,armed,poses=hands.map(h=>classify(h.world))){
    if(t-this.last>230)this.reset();
    this.last=t;
    const fist=poses.some(p=>p.fist&&(p.tucked||!(p.left<=.47)));
    const action=fist&&armed?'off':'';
    const stats={label:'Two hands',progress:0,flex:poses[0].flex,energy:0};
    if(action!==this.event){this.since=t;this.event=action}
    if(action){
      stats.label='Stopping control';
      stats.progress=Math.min(1,(t-this.since)/720);
      if(stats.progress>=1){this.send(action);this.reset()}
    }
    if(armed&&!action&&poses.every(p=>p.ext?.[0]||p.left<.5)){
      const a=hands[0].points[8],b=hands[1].points[8];
      const gap=Math.abs(a.x-b.x)*hands[0].aspect;
      this.anchor??=gap;
      const d=gap-this.anchor;
      if(Math.abs(d)>.036&&t-this.step>85){
        this.send('zoom',{dir:Math.sign(d)});this.anchor=gap;this.step=t;
      }
      stats.label='Zoom  /  Spread or close';stats.energy=.83;
    }else this.anchor=null;
    return stats;
  }
}
