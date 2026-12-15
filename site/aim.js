import {Approach,touching,released} from './pinch.js';
// The camera cursor and hit test share viewport coordinates, including DPI scaling.
export class Aim{
  constructor(pointer){
    this.pointer=pointer;this.approach=new Approach();
    this.dot=document.createElement('div');
    this.dot.className='airPointer';
    document.body.append(this.dot);
    this.reset();
  }
  reset(){
    this.hover?.classList?.remove('aimed');
    if(!this.dot.hidden)this.dot.hidden=true;
    this.hover=this.down=this.pos=null;
    this.last=-Infinity;
    this.approach.reset();this.releasing=0;
  }
  update(h,c,t,{pick,activate,dwell=0,highlight}={}){
    const dialog=document.querySelector('dialog[open]'),container=dialog||document.body;
    if((!this.down&&t-this.last>280)||this.side!==h.side||this.dot.parentNode!==container){
      this.reset();if(this.dot.parentNode!==container)container.append(this.dot);this.side=h.side;
    }
    if(c.tucked){this.reset();return false}
    if(this.down){
      if(t-this.began>1650){this.reset();return false}
      if(!released(c))this.releasing=0;
      else if(c.left>=.56||++this.releasing>=2){
        const hit=this.down;
        this.reset();
        if(hit instanceof HTMLElement){if(hit.isConnected&&hit.getClientRects().length)hit.click()}
        else activate?.(hit);
      }
      return true;
    }
    if(touching(c)&&this.hover&&t-this.last<320){
      this.down=this.hover;this.began=t;this.dot.classList.add('pressed');return true;
    }
    const closing=this.approach.hold(c,t);
    if(closing&&this.hover&&t-this.last<300)return true;
    if(!c.ext[0]||c.left<.47||c.open||c.three||c.two){
      if(t-this.last>225)this.reset();
      return !!this.hover&&c.left<.43;
    }
    const {x,y}=this.pointer.map(h.points[8]);
    const u=Math.max(1,Math.min(innerWidth-1,x*innerWidth)),v=Math.max(1,Math.min(innerHeight-1,y*innerHeight));
    if(!this.pos)this.pos={x:u,y:v};
    const f=this.pos,d=Math.hypot(u-f.x,v-f.y);
    const k=d>8?1:.62;
    if(d>1.5){f.x+=(u-f.x)*k;f.y+=(v-f.y)*k}
    this.last=t;
    const target=document.elementFromPoint(f.x,f.y);
    const dot=this.dot;
    dot.hidden=false;dot.classList.remove('pressed');
    dot.style.translate=f.x+'px '+f.y+'px';
    let hit=target?.closest('button:enabled');
    if(hit?.id==='labToggle'&&!document.body.classList.contains('labMode'))hit=null;
    if(!hit&&!dialog)hit=pick?.(f.x,f.y,target);
    if(this.hover!==hit){
      this.hover?.classList?.remove('aimed');
      this.hover=hit;this.since=t;
      hit?.classList?.add('aimed');
      highlight?.(hit);
    }
    const progress=dwell&&hit?.closest?.('#lab')?Math.min(1,(t-this.since)/dwell):0;
    dot.style.setProperty('--arc',progress*360+'deg');
    if(progress===1){
      this.reset();hit.click();return true;
    }
    return false;
  }
}
