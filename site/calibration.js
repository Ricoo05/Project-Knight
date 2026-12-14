// Per-hand calibration. Keep only unitless ratios, never landmarks or images.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const keys=['Left','Right'];
const key='knight.glove.v2';
const median=values=>{
  const a=[...values].sort((x,y)=>x-y),i=a.length>>1;
  return (a[i]+a[(a.length-1)>>1])*.5;
};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function validProfile(p){
  const between=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
  return p&&between(p.width,.42,1.33)&&between(p.close,.18,.46)&&
    between(p.release,p.close+.115,.75)&&between(p.rest,p.release+.04,3.4)&&
    Array.isArray(p.lengths)&&p.lengths.length===15&&p.lengths.every(v=>between(v,.065,1.1));
}
export function loadProfiles(){
  const out={};
  try{
    const data=JSON.parse(localStorage.getItem(key)||'{}');
    for(const s of keys)if(validProfile(data[s]))out[s]=data[s];
  }catch{}
  return out;
}
export function saveProfiles(profiles){
  try{localStorage.setItem(key,JSON.stringify(profiles));return true}catch{return false}
}
function proportions(h){
  const w=h.world,p=h.points,base=dist(w[0],w[9]);
  if(base<.02||p.some(q=>q.x<.025||q.x>.975||q.y<.025||q.y>.975))return null;
  const width=dist(w[5],w[17])/base,lengths=[];
  for(const start of [1,5,9,13,17])for(let j=start;j<start+3;j++)lengths.push(dist(w[j],w[j+1])/base);
  if(!validProfile({width,lengths,close:.3,release:.48,rest:1}))return null;
  return {width,lengths};
}
export class Calibration{
  constructor(){
    this.side=null;this.phase='palm';this.contacts=[];this.opens=[];this.last=-Infinity;this.clear();
  }
  clear(){this.samples=[];this.progress=0;this.anchor=null}
  advance(next){this.phase=next;this.clear()}
  sample(h,c,t,camAspect,dual=false){
    if(this.phase==='done')return;
    if(t-this.last>210)this.clear();
    this.last=t;
    const p=h.points,side=h.side;
    const x=(.5-(p[0].x+p[9].x)/2)*h.aspect,y=.5-(p[0].y+p[9].y)/2;
    const size=Math.hypot((p[0].x-p[9].x)*h.aspect,p[0].y-p[9].y);
    const palm=this.phase==='palm',pinch=this.phase==='pinch';
    this.hint='';
    if(!keys.includes(side)||this.side&&this.side!==side)this.hint='Use your '+this.side?.toLowerCase()+' hand';
    else if(size<.082)this.hint='Bring your hand closer';
    else if(palm&&dual&&(Math.abs(y)>.19||Math.abs(x)<.06))this.hint='Keep palms apart at mid-height';
    else if(palm&&!dual&&Math.hypot(x,y)*Math.min(1,camAspect/h.aspect)>.143)this.hint='Center your palm in the ring';
    else if(!palm&&[4,8].some(i=>p[i].x<.015||p[i].x>.985||p[i].y<.015||p[i].y>.985))this.hint='Keep both fingertips visible';
    const shape=palm&&proportions(h);
    if(palm&&!shape&&!this.hint)this.hint='Keep your wrist and fingers in view';
    const ok=palm?c.open&&c.left>.56:pinch?
      !c.tucked&&c.left<Math.min(.49,median(this.opens)*.61):
      c.point&&c.left>Math.max(.56,...this.contacts.map(g=>g+.27));
    if(this.hint||!ok){this.clear();return}
    if(this.anchor&&(this.anchor.side!==side||Math.hypot(x-this.anchor.x,y-this.anchor.y)>.052||
       Math.abs(this.anchor.size-size)>size*.22||!palm&&Math.abs(c.left-this.anchor.gap)>(pinch?.13:.25)))this.clear();
    this.anchor??={x,y,size,t,side,gap:c.left};
    this.samples.push(palm?shape:c.left);
    this.progress=Math.min(1,(t-this.anchor.t)/(palm?800:pinch?330:400),this.samples.length/(palm?10:5));
    if(this.progress<1)return;
    if(palm){
      this.side=side;
      this.width=median(this.samples.map(s=>s.width));
      this.lengths=this.samples[0].lengths.map((_,i)=>median(this.samples.map(s=>s.lengths[i])));
      this.advance('point');
    }else if(pinch){
      const gap=median(this.samples);
      if(this.contacts.length&&Math.abs(gap-this.contacts[0])>.16){
        this.contacts=[];this.advance('point');this.hint='Try two matching touches';return;
      }
      this.contacts.push(gap);this.advance('release');
    }else{
      this.opens.push(median(this.samples));
      if(this.contacts.length<2){this.advance('pinch');return}
      const rest=clamp(median(this.opens),.56,3.4);
      const close=clamp(Math.max(...this.contacts)+.105,.22,Math.min(.46,rest-.19));
      const release=clamp(close+(rest-close)*.34,close+.125,Math.min(.75,rest-.05));
      const profile={width:this.width,lengths:this.lengths,close,release,rest};
      if(validProfile(profile)){this.advance('done');return profile}
      this.contacts=[];this.opens=[];this.advance('point');
    }
  }
}
// Keep projected and 3D pose classification in the same units on every surface.
export function calibratedPose(c,profile){
  if(!profile)return c;
  const {close,release,rest}=profile;
  const gap=c.left;
  const left=gap<=close?.32*gap/close:gap<=release?.32+.16*(gap-close)/(release-close):
    .48+.52*(gap-release)/(rest-release);
  return {...c,left:Math.min(3,left),rawGap:gap,contact:gap<=close,released:gap>=release};
}
export const touching=c=>c.contact??(c.left<=.32);
export const released=c=>c.released??(c.left>=.48);

// Lock on approach, before the index curls down. Open again to resume movement.
export class Approach{
  reset(){this.last=null;this.until=0}
  hold(c,t){
    const last=this.last;
    this.last=c.left;
    if(c.left>.92||c.left>(last??0)+.08)this.until=0;
    else if(last!=null&&last-c.left>.062&&c.left<.89)this.until=t+145;
    return t<this.until;
  }
}
