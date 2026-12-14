import {Pointer} from './pointer.js';
const clamp=x=>Math.max(0,Math.min(1,x));
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);
const sub=(p,q)=>[p.x-q.x,p.y-q.y,p.z-q.z];
function angle(a,b,c){
  const x=sub(a,b),y=sub(c,b);
  return Math.acos(Math.max(-1,Math.min(1,x.reduce((s,e,i)=>s+e*y[i],0)/(Math.hypot(...x)*Math.hypot(...y)+1e-10))))*180/Math.PI;
}
export function classify(w){
  let scale=Math.max(.00001,(distance(w[5],w[17])+distance(w[0],w[9])*.83)/2);
  const ratio=(a,b)=>distance(w[a],w[b])/scale;
  let flex=[1,5,9,13,17].map(i=>clamp((356-angle(w[i],w[i+1],w[i+2])-angle(w[i+1],w[i+2],w[i+3]))/152));
  const ext=[5,9,13,17].map((i,k)=>flex[k+1]<.36&&ratio(i+3,0)>ratio(i+1,0)*1.06);
  let [i,m,r,l]=ext;
  let left=ratio(4,8),right=ratio(4,12);
  let fist=!i&&!m&&!r&&!l&&flex.slice(1).every(f=>f>.43)&&ratio(8,0)<1.19;
  let two=i&&m&&!r&&!l;
  return {ext,flex,left,right,fist,two,v:two&&ratio(8,12)>.48,three:i&&m&&r&&!l,point:i&&!m&&!r&&!l,open:i&&m&&r&&l};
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
    const p=data.points,c=forced||classify(data.world);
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
    let indexContact=c.left<.282&&c.left<c.right;
    const targetPinch=!c.fist&&this.canClick && t-this.ready<610 && (indexContact || (c.right<.27 && c.ext[0] && c.left>.48));
    if(targetPinch&&!this.pinch){
      this.pointer.halt();
      this.pinch=indexContact?'left':'right';this.startPinch=t;
      this.hold='';this.progress=0;return info('Pinch');
    }
    const stopFist=c.fist;
    if(stopFist){
      if(this.drag)this.send('release');
      this.pointer.halt();this.drag=false;this.pinch='';this.canClick=false;
    }
    if(this.held('stop',stopFist,t,710,()=>{this.send('off');this.until=t+850;}))return info('Stopping control');
    if(!c.three)this.latched=false;
    if(!this.pinch&&this.held('keys',c.three&&!this.latched,t,1050,()=>{this.send('keys');this.latched=true;this.until=t+440;}))return info('Keyboard');
    if(c.open||c.three){this.pointer.halt();this.scrollY=null;this.canClick=false;this.pinch='';if(this.drag)this.send('release');this.drag=false;return info('Paused');}
    if(this.pinch){
      const left=this.pinch==='left',gap=left?c.left:c.right;
      if(gap>.435){
        this.pointer.halt();
        if(this.drag)this.send('release');
        else if(t-this.startPinch>=33&&t-this.startPinch<780){
          this.send(this.pinch);if(left)this.lastTap=t;
        }
        this.pinch='';this.drag=false;this.canClick=t===this.lastTap;this.ready=t;this.until=t+40;
        return info('Released');
      }
      if(left&&t-this.startPinch>430){
        if(!this.drag){this.drag=true;this.send('down');this.anchor={x:ix,y:iy,px:prev?.x??ix,py:prev?.y??iy};}
        const b=this.anchor;
        this.pointer.push(b.px+ix-b.x,b.py+iy-b.y,t);return info('Dragging');
      }
      return info(left?'Pinch':'Right click');
    }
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
      this.canClick=this.stable>=2;this.ready=t;
      if(t-this.lastTap>90||!prev||Math.hypot(ix-prev.x,iy-prev.y)>.018)this.pointer.push(ix,iy,t);
      return info('Pointer');
    }
    this.stable=0;
    return info('Paused');
  }
}
