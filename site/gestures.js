import {Pointer} from './pointer.js';
import {Approach,touching,released} from './calibration.js';
const clamp=x=>Math.max(0,Math.min(1,x));
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);
const sub=(p,q)=>[p.x-q.x,p.y-q.y,p.z-q.z];
function angle(a,b,c){
  const x=sub(a,b),y=sub(c,b);
  return Math.acos(Math.max(-1,Math.min(1,x.reduce((s,e,i)=>s+e*y[i],0)/(Math.hypot(...x)*Math.hypot(...y)+1e-10))))*180/Math.PI;
}
export function classify(w,points,aspect=1){
  let scale=Math.max(.00001,(distance(w[5],w[17])+distance(w[0],w[9])*.83)/2);
  const ratio=(a,b)=>distance(w[a],w[b])/scale;
  let flex=[1,5,9,13,17].map(i=>clamp((356-angle(w[i],w[i+1],w[i+2])-angle(w[i+1],w[i+2],w[i+3]))/152));
  const ext=[5,9,13,17].map((i,k)=>flex[k+1]<.36&&ratio(i+3,0)>ratio(i+1,0)*1.06);
  let [i,m,r,l]=ext;
  let left=ratio(4,8),right=ratio(4,12);
  // At contact the depth estimate can put the two fingertips on different planes.
  // Use projected separation too, but reject large real depth differences.
  if(points){
    const d=(i,j)=>Math.hypot((points[i].x-points[j].x)*aspect,points[i].y-points[j].y);
    const span=Math.max(.001,d(5,17),d(0,9)*.8);
    left=Math.min(left,Math.max(d(4,8)/span,left*.60));
  }
  let fist=!i&&!m&&!r&&!l&&flex.slice(1).every(f=>f>.43)&&ratio(8,0)<1.19;
  let two=i&&m&&!r&&!l;
  return {ext,flex,left,right,fist,tucked:fist&&ratio(8,0)<.86,two,v:two&&ratio(8,12)>.48,three:i&&m&&r&&!l,point:i&&!m&&!r&&!l,open:i&&m&&r&&l};
}
export function thumbSpan(data){
  const p=data.points,a=data.aspect||1;
  const palm=Math.hypot((p[0].x-p[9].x)*a,p[0].y-p[9].y);
  return Math.abs(p[4].x-p[8].x)*a/Math.max(.055,palm);
}
export class Gestures {
  constructor(send){
    this.send=send;this.pointer=new Pointer(send);this.armed=false;this.until=0;this.last=0;this.side='';this.reset();
  }
  reset(){
    if(this.drag)this.send('release');this.drag=false;
    this.pinch='';this.canClick=false;this.hold='';this.progress=0;
    this.pointer.reset();this.scrollY=null;this.ready=0;this.latched=false;this.stable=0;
    this.lastTap=-1000;this.colorHeld=false;
    this.soloZoom=null;this.releasing=0;this.reopen=false;this.approach=new Approach();
  }
  enable(value,t){
    this.armed=value;this.reset();this.until=t+(value?140:470);
  }
  clear(t){
    this.pointer.halt();
    if(t-this.last>130)this.reset();
    return {label:this.armed?'Paused':'No hand',progress:0,energy:0};
  }
  held(name,on,t,ms,action){
    if(!on){if(this.hold===name){this.hold='';this.progress=0}return false;}
    if(this.hold!==name){this.begin=t;this.hold=name;}
    this.progress=clamp((t-this.begin)/ms);
    if(this.progress===1){this.hold='';this.progress=0;action();}
    return true;
  }
  update(data,t,forced){
    if(this.side!==data.side||t-this.last>235)this.reset();
    this.side=data.side;this.last=t;
    const p=data.points,c=forced||classify(data.world,p,data.aspect);
    const closing=this.approach.hold(c,t);
    let label='Tracking',energy=clamp(1.1-c.left);
    if(c.fist)label='Fist';
    else if(c.left<.31)label='Pinch';
    else if(c.v)label='V sign';
    else if(c.three)label='Three fingers';
    else if(c.open)label='Open palm';
    else if(c.point)label='Pointing';
    const info=name=>({label:name||label,energy,progress:this.progress,flex:c.flex});
    if(t<this.until)return info();
    if(!this.armed){
      if(this.held('lab',c.three,t,1200,()=>{this.send('lab');this.until=t+850;}))return info('Opening lab');
      if(c.left>.43)this.colorHeld=false;
      if(this.held('color',!this.colorHeld&&!c.fist&&c.left<.285,t,780,()=>{
        this.colorHeld=true;this.send('palette');
      }))return info('Next finish');
      if(this.held('home',this.mini&&c.open,t,1250,()=>this.send('studio')))return info('Opening studio');
      this.held('start',c.v&&c.left>.4,t,1500,()=>{this.send('on');this.until=t+900;});
      return info(this.hold==='start'?'Enabling control':label);
    }
    const {x:ix,y:iy}=this.pointer.map(p[8]);
    const prev=this.pointer.position;
    const pointing=c.point && c.left>(this.stable ? .39 : .45);
    if(!pointing&&!this.drag)this.pointer.halt();
    // A raised middle, ring and little finger distinguish zoom from a pointer click.
    const ok=c.ext[1]&&c.ext[2]&&c.ext[3];
    if(!this.pinch&&ok&&(!this.canClick||c.open||this.soloZoom)){
      const a=data.aspect||1;
      const span=Math.abs(p[4].x-p[8].x)*a;
      this.soloZoom??={span,palm:Math.max(.055,Math.hypot((p[0].x-p[9].x)*a,p[0].y-p[9].y))};
      const delta=(span-this.soloZoom.span)/this.soloZoom.palm;
      if(Math.abs(delta)>.14&&t-(this.lastZoom||0)>85){
        this.send('zoom',{dir:Math.sign(delta)});this.soloZoom.span=span;this.lastZoom=t;
      }
      this.scrollY=null;this.hold='';this.progress=0;this.canClick=false;
      return info(t-this.lastZoom<600?'Zoom':'Zoom ready');
    }
    this.soloZoom=null;
    if(this.reopen&&c.left>.53)this.reopen=false;
    const indexContact=touching(c)&&((c.rawGap??c.left)<c.right+.08||!c.ext[0])&&!c.tucked;
    const targetPinch=!this.reopen&&this.canClick&&t-this.ready<920&&
      (indexContact || (!c.fist&&c.right<.27&&c.ext[0]&&c.left>.49));
    if(targetPinch&&!this.pinch){
      this.pointer.halt();
      this.pinch=indexContact?'left':'right';this.startPinch=t;
      this.releasing=0;this.anchor=null;this.scrollY=null;
      this.hold='';this.progress=0;return info('Pinch');
    }
    const stopFist=c.fist&&(c.tucked||this.pinch!=='left');
    if(stopFist){
      if(this.drag)this.send('release');
      this.pointer.halt();this.drag=false;this.pinch='';this.canClick=false;
    }
    if(this.held('stop',stopFist,t,710,()=>{this.send('off');this.until=t+850;}))return info('Stopping control');
    if(!c.three)this.latched=false;
    if(!this.pinch&&this.held('keys',c.three&&!this.latched,t,1050,()=>{this.send('keys');this.latched=true;this.until=t+440;}))return info('Keyboard');
    if(this.pinch){
      const left=this.pinch==='left',gap=left?c.left:c.right;
      if(left?released(c):gap>.435){
        // A clear release fires immediately. Require two samples for marginal openings.
        if(++this.releasing<2&&gap<.56)return info('Pinch');
        this.pointer.halt();
        if(this.drag)this.send('release');
        else if(t-this.startPinch>=12&&t-this.startPinch<2400){
          this.send(this.pinch);if(left)this.lastTap=t;
        }
        this.reopen=left&&gap<=.53;
        this.pinch='';this.drag=false;this.canClick=t===this.lastTap;this.ready=t;this.until=t+40;
        return info('Released');
      }
      this.releasing=0;
      if(left&&t-this.startPinch>=280){
        this.anchor??={x:ix,y:iy,px:prev?.x??ix,py:prev?.y??iy};
        const b=this.anchor;
        if(!this.drag){
          if(t-this.startPinch<400||Math.hypot(ix-b.x,(iy-b.y)*.6)<.022)return info('Pinch');
          this.drag=true;this.send('down');
        }
        this.pointer.push(b.px+ix-b.x,b.py+iy-b.y,t);return info('Dragging');
      }
      return info(left?'Pinch':'Right click');
    }
    if(c.open||c.three){this.scrollY=null;this.canClick=false;this.stable=0;return info('Paused');}
    if(c.two){
      this.canClick=false;
      let y=(p[8].y+p[12].y)*.5;
      if(this.scrollY===null)this.scrollY=y;
      let diff=this.scrollY-y;
      if(Math.abs(diff)>.028&&t-(this.wheel||0)>60){this.send('scroll',{dir:Math.sign(diff)});this.scrollY=y;this.wheel=t;}
      return info('Scroll');
    }
    this.scrollY=null;
    if(pointing){
      this.stable++;
      this.canClick=true;this.ready=t;
      if(prev&&closing){
        this.pointer.halt();return info('Pointer');
      }
      if(t-this.lastTap>90||!prev||Math.hypot(ix-prev.x,iy-prev.y)>.018)this.pointer.push(ix,iy,t);
      return info('Pointer');
    }
    this.stable=0;
    return info('Paused');
  }
}
