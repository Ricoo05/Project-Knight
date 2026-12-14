import {elements} from './elements.js';
import {Assembly} from './atoms.js';
import {classify} from './gestures.js';
const $=id=>document.getElementById(id),clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const hues={'Nonmetal':'#70f7dd','Noble gas':'#cc9dff','Alkali metal':'#ff8364','Alkaline earth metal':'#f5c57c','Metalloid':'#9cd485','Transition metal':'#69d6ff','Post-transition metal':'#93adde','Halogen':'#eb9bc6','Lanthanide':'#76b6ff','Actinide':'#b6a7e8'};
const markup=`
<div id="catalog">
  <div id="catalogTitle"><span>ELEMENT LAB</span>Periodic table</div>
  <div id="matrix">
    <div id="focusCard"><b id="zNumber"></b><strong id="chemical"></strong><div><h2 id="fullName"></h2><small id="family"></small></div></div>
    <div class="series ln">57–71</div><div class="series ac">89–103</div>
  </div>
</div>
<div id="detail">
  <aside class="elementInfo">
    <button id="returnTable">‹ &nbsp; Periodic table</button>
    <div class="mono" id="elementFamily"></div>
    <div id="elementSymbol"></div><h2 id="elementName"></h2>
    <div id="isotope"></div>
    <dl><dt>Protons</dt><dd id="protons"></dd><dt>Neutrons</dt><dd id="neutrons"></dd><dt>Electrons</dt><dd id="electrons"></dd></dl>
    <div class="mono">ELECTRONS PER SHELL</div><div id="shells"></div>
    <div id="config"></div>
  </aside>
  <aside class="pairInfo">
    <div class="mono" id="companion"></div>
    <div id="companionArt"></div><h2 id="formula"></h2><div id="species"></div>
    <button id="swap"></button>
    <div id="magnify"></div>
  </aside>
  <div class="mono" id="diagram"></div>
</div>
<div id="readout"><i></i><span id="labTip"></span><div id="holdBar"></div></div>
<div class="laser" id="laser0"></div><div class="laser" id="laser1"></div>
`;
export class Lab{
  constructor(view,motion){
    this.view=view;this.motion=motion;this.model=new Assembly(view);
    this.panel=document.createElement('section');this.panel.id='lab';this.panel.innerHTML=markup;
    document.body.appendChild(this.panel);
    this.chosen=elements[25];this.cells=[];
    for(let e of elements){
      const b=document.createElement('button');
      b.className='tile';b.dataset.z=e.z;b.style.gridArea=e.y+' / '+e.x;
      b.style.setProperty('--tint',hues[e.family]);b.title=e.name;
      b.innerHTML='<small>'+e.z+'</small><strong>'+e.symbol+'</strong>';
      b.onpointerenter=()=>{if(!this.detail)this.select(e)};
      b.onclick=()=>{this.select(e);this.inspect()};
      this.cells.push(b);$('matrix').appendChild(b);
    }
    $('returnTable').onclick=()=>this.table();
    $('swap').onclick=()=>this.switchModel();
    $('detail').addEventListener('wheel',e=>{
      if(!this.detail)return;
      this.target=clamp(this.target*Math.exp(-e.deltaY*.0012),.47,1.75);
    },{passive:true});
    $('detail').onpointerdown=e=>{
      if(e.target.closest('aside'))return;this.drag=[e.clientX,e.clientY];
      $('detail').setPointerCapture(e.pointerId);
    };
    $('detail').onpointermove=e=>{
      if(!this.drag)return;
      this.rot.y+=(e.clientX-this.drag[0])*.01;this.rot.x+=(e.clientY-this.drag[1])*.01;
      this.drag=[e.clientX,e.clientY];
    };
    $('detail').onlostpointercapture=()=>this.drag=null;
    window.addEventListener('keydown',e=>{if(this.active&&e.key==='Escape')this.back()});
  }
  open(){
    this.active=true;this.lock=performance.now()+520;
    document.body.classList.add('labMode');
    $('labToggle').textContent='Hand studio';
    this.select(this.chosen);this.table();
  }
  close(){
    this.active=false;this.lost();this.motion.enable(false,performance.now());
    document.body.classList.remove('labMode','inspect');
    $('labToggle').textContent='Element lab';
    this.view.liveTo=0;this.view.other.liveTo=0;
  }
  back(){this.detail?this.table():this.close()}
  table(){
    this.detail=false;this.lost();this.lock=performance.now()+500;
    document.body.classList.remove('inspect');
    this.view.r.clear();
    this.hint='Point to highlight  ·  Hold still or spread two index fingers to inspect  ·  Fist to exit';
    this.tip();
  }
  tip(text,progress=0){
    $('labTip').textContent=text||this.hint;
    $('holdBar').style.width=100*clamp(progress,0,1)+'%';
  }
  select(e){
    this.cells[this.chosen.z-1].classList.remove('selected');
    this.chosen=e;this.cells[e.z-1].classList.add('selected');
    this.panel.style.setProperty('--el',hues[e.family]);
    $('zNumber').textContent=String(e.z).padStart(3,'0');
    $('chemical').textContent=e.symbol;
    $('fullName').textContent=e.name;$('family').textContent=e.family;
  }
  inspect(){
    this.detail=true;this.lost();
    document.body.classList.add('inspect');
    const e=this.chosen;
    this.rot={x:-.12,y:.1,z:-.13};this.target=.91;this.scale=.155;
    this.model.build(e);this.chemical=false;
    this.lock=performance.now()+270;
    $('elementFamily').textContent=e.family.toUpperCase();
    $('elementSymbol').textContent=e.symbol;$('elementName').textContent=e.name;
    $('isotope').textContent='Isotope  /  '+e.symbol+'–'+e.mass;
    $('protons').textContent=e.z;$('neutrons').textContent=e.mass-e.z;$('electrons').textContent=e.z;
    $('shells').textContent=e.shells.join(' · ');
    $('config').textContent=e.config;
    this.caption();
  }
  caption(){
    const m=this.model.example,c=this.chemical;
    $('companion').textContent=c?'ATOM':m?'MOLECULE':'ATOMIC STRUCTURE';
    $('companionArt').hidden=!m;
    $('formula').textContent=c?this.chosen.symbol:m?m.formula:this.chosen.shells.length+' shells';
    $('species').textContent=c?this.chosen.name:m?m.label:'Neutral atom';
    $('swap').hidden=!m;
    $('swap').textContent=c?'Inspect atom':'Inspect molecule';
    $('diagram').textContent=c?m.formula+'   /   BALL AND STICK':'SHELL MODEL   /   SCHEMATIC ORBITS';
    this.hint='Spread to zoom  ·  Move one index to rotate'+(m?'  ·  Hold one palm to swap':'')+'  ·  Fist to go back';
    this.tip();
  }
  switchModel(){
    if(!this.model.example)return;
    this.chemical=!this.chemical;this.target=.91;this.scale=.3;this.caption();
  }
  lost(){
    this.span=null;this.finger=null;this.gaze=null;this.held=null;this.lastInput=0;
    this.cursor=null;this.twist=null;
    $('laser0').hidden=$('laser1').hidden=true;
    this.tip();
  }
  input(hands,t){
    if(t<this.lock)return;
    const poses=hands.map(h=>classify(h.world));
    if(t-this.lastInput>260)this.lost();
    this.lastInput=t;
    const two=hands.length===2;
    const action=poses.some(p=>p.fist)?'back':!two&&poses[0].open&&this.detail&&this.model.example?'swap':'';
    if(action!==this.held){this.held=action;this.since=t}
    if(action){
      const progress=(t-this.since)/(action==='swap'?1000:850);
      this.tip(action==='swap'?'Switching model':this.detail?'Returning to table':'Leaving the lab',progress);
      this.finger=null;this.span=null;this.gaze=null;
      if(progress>=1){
        if(action==='back')this.back();
        else if(!this.latched){this.switchModel();this.latched=true}
        this.lock=t+490;
      }
      return;
    }
    this.latched=false;
    const positions=hands.map(h=>{
      const tip=h.points[8];
      const p=this.motion.pointer.map(tip);
      return {x:clamp(p.x,0,1),y:clamp(p.y,0,1),a:1-tip.x,b:tip.y};
    });
    $('laser1').hidden=!two;
    positions.forEach((p,i)=>{
      const l=$('laser'+i);l.hidden=false;
      l.style.left=100*(two?p.a:p.x)+'%';l.style.top=100*(two?p.b:p.y)+'%';
    });
    const [p,q]=positions;
    if(two){
      this.gaze=this.finger=null;
      const dx=(p.a-q.a)*hands[0].aspect,dy=p.b-q.b;
      const d=Math.hypot(dx,dy),angle=Math.atan2(dy,dx);
      if(this.span===null){
        this.span=d;this.startScale=this.target;this.twist=angle;this.baseRot=this.rot?.z||0;
      }
      if(!this.detail){
        this.span=Math.min(d,this.span);
        this.tip('Spread to inspect '+this.chosen.name,(d-this.span)/.129);
        if(d-this.span>.129)this.inspect();
      }else{
        this.target=clamp(this.startScale+(d-this.span)*1.68,.47,1.75);
        this.rot.z=this.baseRot+Math.atan2(Math.sin(this.twist-angle),Math.cos(this.twist-angle));
        this.tip('Move hands together or apart to zoom  ·  Tilt to rotate');
      }
      return;
    }
    this.span=null;
    if(!this.detail){
      if(!poses[0].ext[0]){
        this.gaze=null;this.tip();return;
      }
      if(!this.cursor)this.cursor={x:p.x,y:p.y};
      this.cursor.x+=.64*(p.x-this.cursor.x);this.cursor.y+=.64*(p.y-this.cursor.y);
      const bounds=$('matrix').getBoundingClientRect();
      const x=Math.floor((innerWidth*this.cursor.x-bounds.x)*18/bounds.width)+1;
      const y=Math.floor((innerHeight*this.cursor.y-bounds.y)*9/bounds.height)+1;
      const item=elements.find(e=>e.x===x&&e.y===y);
      if(!item){this.gaze=null;this.tip();return}
      if(this.gaze!==item){
        this.gaze=item;this.timer=t;this.select(item);
      }
      const v=(t-this.timer)/1100;
      this.tip('Hold to inspect '+item.name+'  ·  or spread both index fingers',v);
      if(v>=1)this.inspect();
    }else{
      if(poses[0].ext[0]||poses[0].left<.32){
        if(this.finger){
          this.rot.y+=(p.a-this.finger.a)*8.4;
          this.rot.x+=(p.b-this.finger.b)*6.3;
        }
        this.finger=p;
      }else this.finger=null;
      this.tip();
    }
  }
  frame(time,dt){
    if(!this.detail)return;
    this.scale+=(this.target-this.scale)*(1-Math.exp(-dt*12));
    if(!this.finger&&!this.drag&&this.span===null)this.rot.y+=dt*.19;
    const msg=(this.scale/.91).toFixed(2)+'×  /  ZOOM';
    if($('magnify').textContent!==msg)$('magnify').textContent=msg;
    this.model.frame(time/1000,this.scale,this.rot,this.chemical);
  }
}
