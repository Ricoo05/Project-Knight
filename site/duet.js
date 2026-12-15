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
// Motion history helps assign identities. Never render a historical detection.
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
function duplicate(a,b){
  const p=a.points,q=b.points;
  const span=Math.max(.025,dist(p[0],p[9]),dist(q[0],q[9]),dist(p[5],p[17]),dist(q[5],q[17]));
  // Two hands can cross at the wrist. Require matching knuckle axes and
  // fingers before merging, regardless of the detector's left/right labels.
  if(dist(p[0],q[0])>.32*span||dist(p[9],q[9])>.27*span)return false;
  const axis=Math.hypot(p[5].x-p[17].x-q[5].x+q[17].x,p[5].y-p[17].y-q[5].y+q[17].y);
  if(axis>.36*span)return false;
  let matches=0;
  for(let i=0;i<21;i++)if(dist(p[i],q[i])<.26*span)matches++;
  return matches>=16;
}
export class Hands{
  tracks=[];
  reset(){this.tracks=[];this.blocked=false;this.candidate=null}
  detect(raw,t){
    let [a,b]=raw||[];
    if(!b){
      this.candidate=null;
      return this.order(a?[a]:[],t);
    }
    const [u,v]=this.tracks;
    if(u&&t-u.t<200&&score(u,b,t)<score(u,a,t))[a,b]=[b,a];
    if(duplicate(a,b)){
      this.candidate=null;
      return this.order([a],t);
    }
    // First hand is immediate. A new second hand must persist into a
    // second sample. A known crossing can resume without waiting again.
    const known=v&&t-Math.min(u.t,v.t)<195;
    const prior=this.candidate;
    this.candidate={h:b,t};
    if(!known&&(!prior||t-prior.t>105||dist(prior.h.points[9],b.points[9])>.18))
      return this.order([a],t);
    return this.order([a,b],t);
  }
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
