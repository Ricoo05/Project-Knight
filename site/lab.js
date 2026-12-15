import {elements} from './elements.js';
import {Assembly} from './atoms.js';
import {Aim} from './aim.js';
import {particles,subshells,constituents} from './matter.js';
import {classify,thumbSpan} from './gestures.js';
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
  <aside class="elementInfo" id="facts"></aside>
  <aside class="pairInfo" id="analysis"></aside>
  <div class="mono" id="diagram"></div>
</div>
<div id="readout"><i></i><span id="labTip"></span><div id="holdBar"></div></div>
`;
export class Lab{
  constructor(view,motion){
    this.aim=new Aim(motion.pointer);this.view=view;this.motion=motion;this.model=new Assembly(view);
    this.panel=document.createElement('section');this.panel.id='lab';this.panel.innerHTML=markup;
    document.body.appendChild(this.panel);
    this.chosen=elements[25];this.cells=[];
    for(let e of elements){
      const b=document.createElement('button');
      b.className='tile';b.dataset.z=e.z;b.style.gridArea=e.y+' / '+e.x;
      b.style.setProperty('--tint',hues[e.family]);b.title=e.name;
      b.innerHTML='<small>'+e.z+'</small><strong>'+e.symbol+'</strong>';
      b.onpointerenter=()=>{if(!this.detail&&!this.aim.hover)this.select(e)};
      b.onclick=()=>{this.select(e);this.inspect()};
      this.cells.push(b);$('matrix').appendChild(b);
    }
    this.history=[];
    $('detail').addEventListener('wheel',e=>this.zoomTo(this.target*Math.exp(-e.deltaY*.0015)),{passive:true});
    $('detail').onpointerdown=e=>{
      if(e.target.closest('aside'))return;
      this.drag=[e.clientX,e.clientY];this.moved=0;
      $('detail').setPointerCapture(e.pointerId);
    };
    $('detail').onpointermove=e=>{
      if(!this.drag)return;
      const x=e.clientX-this.drag[0],y=e.clientY-this.drag[1];
      this.moved+=Math.hypot(x,y);
      this.rot.y+=x*.01;this.rot.x+=y*.01;
      this.drag=[e.clientX,e.clientY];
    };
    $('detail').onpointerup=e=>{
      if(this.drag&&this.moved<6)this.activate(this.model.pick(e.clientX,e.clientY));
    };
    $('detail').onlostpointercapture=()=>this.drag=null;
    window.addEventListener('keydown',e=>{if(this.active&&e.key==='Escape'&&!e.repeat)this.back()});
  }
  open(){
    this.active=true;this.lock=performance.now()+80;
    document.body.classList.add('labMode');
    $('labToggle').textContent='Hand studio';
    this.select(this.chosen);this.table();
  }
  close(){
    this.fullView(false);this.active=false;this.lost();this.motion.enable(false,performance.now());
    document.body.classList.remove('labMode','inspect');
    $('labToggle').textContent='Periodic table';
    this.view.liveTo=0;this.view.other.liveTo=0;
  }
  back(){
    if(this.full){this.zoomTo(.91);this.lost();return}
    if(!this.detail){this.close();return}
    if(!this.history.length){this.table();return}
    const old=this.history.pop();
    this.select(old.element);this.inspect(old.kind,old.index,false);
    this.rot=old.rot;this.target=old.target;
  }
  table(){
    this.fullView(false);this.history=[];this.detail=false;this.lost();this.lock=performance.now()+80;
    document.body.classList.remove('inspect');
    this.view.r.clear();
    this.hint='Point at any element  ·  Pinch and release or hold still to inspect  ·  Fist to exit';
    this.tip();
  }
  tip(text,progress=0){
    const tip=$('labTip'),message=text||this.hint;
    if(tip.textContent!==message)tip.textContent=message;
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
  fullView(on){
    if(!!this.full===on)return;
    this.full=on;
    document.body.classList.toggle('fullZoom',on);
    host(on?'fullscreen':'restore');
  }
  zoomTo(value){
    if(!this.detail)return;
    this.target=clamp(value,.47,1.75);
    this.fullView(this.target>=(this.full?1.56:1.69));
    if(this.full)this.target=1.75;
  }
  inspect(kind='atom',index,save=true,element=this.chosen){
    if(this.detail&&save){
      this.history.push({element:this.chosen,kind:this.kind,index:this.index,rot:this.rot,target:this.full?.91:this.target});
    }
    const rebuild=!this.detail||element!==this.built;
    this.select(element);
    this.detail=true;this.lost();this.fullView(false);
    document.body.classList.add('inspect');
    if(rebuild){
      this.model.build(element);this.built=element;this.subs=subshells(element);
    }
    this.kind=kind;
    this.index=index??(kind==='orbital'?this.subs.length-1:0);
    this.rot={x:-.12,y:.1,z:kind==='orbital'?.18:-.13};this.target=.91;this.scale=.29;
    this.model.inspect(kind==='properties'?'atom':kind,this.subs[this.index]);
    this.lock=performance.now()+80;
    this.summary();
  }
  switchModel(){
    if(!this.model.example)return;
    if(this.kind==='molecule')this.back();
    else if(this.kind==='atom')this.inspect('molecule');
  }
  activate(hit){
    if(!hit)return;
    if(hit.kind==='atom')this.inspect('atom',0,true,elements.find(e=>e.symbol===hit.symbol));
    else if(hit.kind==='orbital'){
      let left=hit.index;
      const sub=this.subs.findIndex(s=>s.n===hit.shell&&(left-=s.count)<0);
      this.inspect('orbital',sub<0?undefined:sub);
    }else this.inspect(hit.kind,hit.index);
  }
  locator(parent){
    const map=document.createElement('canvas'),ctx=map.getContext('2d');
    map.width=230;map.height=230;map.className='locator';
    const {pts,r}=this.model.nuclear;
    const cloud=pts.map((p,j)=>{
      const id=this.model.nucleons[j];
      return {x:p.x*.89+p.z*.456,y:p.y,z:-p.x*.456+p.z*.89,kind:id.kind,index:id.index};
    }).sort((a,b)=>a.z-b.z);
    const selected=cloud.find(p=>p.kind===this.kind&&p.index===this.index);
    const s=94/(Math.max(...pts.map(p=>p.length()))+r);
    ctx.translate(115,115);
    for(const p of [...cloud,selected]){
      const on=p===selected;
      ctx.beginPath();ctx.arc(p.x*s,-p.y*s,Math.max(5,r*s*.9),0,Math.PI*2);
      ctx.fillStyle=on?'#fff':p.kind==='neutron'?'#5f92bab0':'#ff663d99';ctx.fill();
      ctx.lineWidth=1;ctx.strokeStyle='#031321ac';ctx.stroke();
      if(on){
        ctx.beginPath();ctx.arc(p.x*s,-p.y*s,Math.max(10,r*s*1.09),0,Math.PI*2);
        ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();
      }
    }
    map.title='Selected nucleon in the model';
    map.setAttribute('aria-label',this.kind+' '+(this.index+1)+' in the schematic nucleus');
    map.onclick=ev=>{
      const box=map.getBoundingClientRect();
      const hit=map.pick(ev.clientX-box.x,ev.clientY-box.y,box);
      if(hit)this.inspect(hit.kind,hit.index,false);
    };
    map.pick=(x,y,box)=>cloud.findLast(p=>Math.hypot(x/box.width*230-115-p.x*s,y/box.height*230-115+p.y*s)<Math.max(6,r*s));
    parent.append(map);
  }
  summary(){
    const e=this.chosen,m=this.model.example,n=e.mass-e.z,k=this.kind,i=this.index;
    const left=$('facts'),right=$('analysis');
    left.replaceChildren();right.replaceChildren();
    function add(parent,tag,txt,cls=''){
      const node=document.createElement(tag);node.textContent=txt;node.className=cls;parent.append(node);return node;
    }
    function button(parent,label,func,cls=''){
      const b=add(parent,'button',label,cls);b.onclick=func;return b;
    }
    const facts=(parent,rows)=>{
      const dl=add(parent,'dl','');
      for(const [key,value,unit=''] of rows){
        if(value==null||value==='')continue;
        add(dl,'dt',key);add(dl,'dd',value+unit);
      }
    };
    const step=(count,label)=>{
      const row=add(right,'div','','stepper');
      const change=d=>this.inspect(k,(i+d+count)%count,false);
      if(count>1)button(row,'‹',()=>change(-1));
      add(row,'span',label,'mono');
      if(count>1)button(row,'›',()=>change(1));
    };
    const link=(label,kind,index)=>button(right,label,()=>this.inspect(kind,index),'jump '+kind);
    const note=text=>add(right,'p',text);
    const title=text=>add(right,'div',text,'mono');
    const identity=(category,symbol,name,subtitle)=>{
      add(left,'div',category,'mono');
      add(left,'strong',symbol,'mark');
      add(left,'h2',name);
      add(left,'div',subtitle,'subtitle');
    };
    const nav=add(left,'div','','labNav');
    if(this.history.length)button(nav,'‹ Back',()=>this.back());
    button(nav,'Periodic table',()=>this.table());
    let diagram='';
    const iso=e.symbol+'–'+e.mass;
    if(k==='atom'||k==='properties'||k==='nucleus'){
      identity(e.family.toUpperCase(),e.symbol,e.name,'Isotope  /  '+iso+'   ·   Period '+e.period);
      const counts=[['Protons',e.z],['Neutrons',n]];
      if(k!=='nucleus')counts.push(['Electrons',e.z]);
      else counts.push(['Nuclear charge','+'+e.z+' e']);
      facts(left,counts);
      if(k==='nucleus'){
        add(left,'div','NEUTRON / PROTON','mono');add(left,'h3',(n/e.z).toFixed(3));
        title('NUCLEUS   /   A = '+e.mass);
        note('Pinch a visible sphere to isolate it. Use the arrows inside a particle view to reach even the ones buried in the core.');
        link('Proton   ·   '+e.z,'proton');
        if(n)link('Neutron   ·   '+n,'neutron');
        facts(right,[['Valence u',2*e.z+n],['Valence d',e.z+2*n]]);
        diagram='NUCLEONS   /   EXPANDED SCHEMATIC';
      }else{
        add(left,'div','ELECTRONS PER SHELL','mono');
        add(left,'h3',e.shells.join(' · '));
        add(left,'div',e.config,'config');
        diagram='SHELL COUNTS   /   SCHEMATIC PATHS';
        if(k==='properties'){
          title('ELEMENT DATA   /   PUBCHEM');
          facts(right,[['Weight',e.weight],['State',e.state],['Atomic radius',e.radius,' pm'],['Ionization',e.ionization,' eV'],['Affinity',e.affinity,' eV'],['Pauling χ',e.negative],['Melting',e.melt,' K'],['Boiling',e.boil,' K'],['Discovery',e.discovered]]);
          if(e.oxidation)note('Oxidation states   '+e.oxidation);
        }else{
          title('INSPECT   /   '+iso);
          link('Nucleus','nucleus');
          link('Electron orbitals','orbital');
          link('Element properties','properties');
          if(m)link(m.formula+'   ·   Molecule','molecule');
          facts(right,[['Atomic no.',e.z],['State',e.state],['Ionization',e.ionization,' eV']]);
        }
      }
    }else if(k==='molecule'){
      identity('MOLECULE',m.formula,m.label,'Ball and stick');
      left.querySelector('.mark').classList.add('formula');
      title('CONSTITUENT ATOMS');
      for(const s of new Set(m.atoms.map(a=>a[0]))){
        const atom=elements.find(o=>o.symbol===s);
        button(right,atom.name+'   × '+m.atoms.filter(a=>a[0]===s).length,()=>this.inspect('atom',0,true,atom),'jump');
      }
      note('Pinch any sphere to open its element as a neutral atom.');
      diagram='MOLECULAR GEOMETRY   /   SIMPLIFIED BONDS';
    }else if(k==='orbital'){
      const sub=this.subs[i];
      identity(iso+'   /   ELECTRONS',sub.label,'Orbital study','Hydrogen-like reference');
      facts(left,[['Subshell count',sub.count],['Capacity',2*(2*sub.l+1)],['Principal n',sub.n],['Angular ℓ',sub.l],['Magnetic m',0],['Radial nodes',sub.n-sub.l-1],['Angular nodes',sub.l]]);
      title('OCCUPIED SUBSHELLS');
      step(this.subs.length,sub.label+'   /   '+(i+1)+' of '+this.subs.length);
      note('Point density represents probability. Cyan and amber show opposite signs of the wavefunction. Nodes separate the lobes or radial regions.');
      link('Electron','electron');
      diagram='|ψ|²   /   ONE ORIENTATION   /   NORMALIZED SCALE';
    }else{
      const [name,symbol,family,charge,spin,energy,desc]=particles[k];
      identity(iso+'   /   '+family.toUpperCase(),symbol,name,'Particle properties');
      facts(left,[['Charge',charge],['Spin',spin+' ℏ'],['Rest energy',energy]]);
      if(k==='proton'||k==='neutron'){
        const total=k==='proton'?e.z:n;
        this.locator(right);
        step(total,name+' '+(i+1)+' / '+total);
        add(left,'p',desc);
        title('VALENCE   /   '+constituents(k).map(v=>v[0]).join(' '));
        constituents(k).forEach((v,j)=>link(particles[v][0]+'   '+(j+1),v,j));
        link('Gluons','gluon');
        diagram='QUARK CONTENT   /   CONCEPTUAL VIEW';
      }else{
        title('STANDARD MODEL');
        note(desc);
        note('This is an elementary particle. The graphic is symbolic. No internal structure has been established.');
        diagram='ELEMENTARY PARTICLE   /   SYMBOLIC VIEW';
      }
    }
    const tools=add(right,'div','','labNav');
    const freeze=button(tools,this.frozen?'Resume':'Freeze',()=>{this.frozen=!this.frozen;freeze.textContent=this.frozen?'Resume':'Freeze'});
    button(tools,'Full view',()=>this.zoomTo(1.75));
    $('diagram').textContent=diagram;
    this.hint='Point and pinch to select  ·  V to rotate  ·  Spread horizontally to zoom  ·  Fist to go back';
    this.tip();
  }
  lost(){
    this.span=this.finger=this.solo=this.held=null;this.lastInput=0;
    this.aim.reset();this.tip();
  }
  adjust(gap,gain){
    if(this.span==null){this.span=gap;this.startScale=this.target;return}
    const value=this.startScale+(gap-this.span)*gain;
    this.zoomTo(value);
    if(value>=1.75||value<=.47){this.span=gap;this.startScale=this.target}
  }
  input(hands,t,poses=hands.map(h=>classify(h.world,h.points,h.aspect))){
    if(t<this.lock)return;
    if(!hands.length){this.lost();return}
    if(t-this.lastInput>260)this.lost();
    this.lastInput=t;
    const pair=hands.length===2&&!!poses[0].open===!!poses[1].open&&poses.every(c=>c.ext[0]||c.left<.5&&!c.tucked);
    const previous=hands.findIndex(hand=>hand.side===this.side);
    const active=!pair&&previous>=0&&(this.aim.down||this.aim.hover&&poses[previous].left<.44)?previous:
      !pair&&poses.length===2&&(!poses[0].ext[0]||poses[0].open)&&poses[1].point?1:0;
    const h=hands[active],c=poses[active],p=h.points[8];
    if(pair!==this.pair||this.side!==h.side){
      this.pair=pair;this.side=h.side;
      this.span=this.solo=this.finger=null;this.aim.reset();
    }
    const back=poses.some(v=>v.fist&&(v.tucked||v.left>.47||!pair&&!this.aim.down&&!this.aim.hover&&!this.solo));
    const action=back?'back':'';
    if(!action)this.latched=false;
    if(action!==this.held){this.held=action;this.since=t}
    if(action){
      this.finger=this.span=this.solo=null;this.aim.reset();
      if(this.latched)return;
      const progress=(t-this.since)/800;
      this.tip('Going back',progress);
      if(progress>=1){
        this.latched=true;
        this.back();
        this.lock=t+100;
      }
      return;
    }
    if(pair){
      this.aim.reset();this.finger=null;
      const gap=Math.abs(hands[0].points[8].x-hands[1].points[8].x)*h.aspect;
      if(this.detail){
        this.adjust(gap,5.45);
        this.tip('Move horizontally to zoom');
      }else{
        this.span=Math.min(gap,this.span??gap);
        this.tip('Spread to inspect '+this.chosen.name,(gap-this.span)/.085);
        if(gap-this.span>.085)this.inspect();
      }
      return;
    }
    const ok=c.ext[1]&&c.ext[2]&&c.ext[3];
    if(this.detail&&!this.aim.down&&!c.tucked&&
      (this.solo||ok||c.left<=.32&&!this.aim.hover||this.full&&c.point&&thumbSpan(h)>.65)){
      this.finger=null;this.aim.reset();
      this.solo??={palm:Math.max(.055,Math.hypot((h.points[0].x-h.points[9].x)*h.aspect,h.points[0].y-h.points[9].y))};
      const gap=Math.abs(h.points[4].x-p.x)*h.aspect/this.solo.palm;
      this.solo.initial??=gap;
      if(Math.abs(this.solo.initial-gap)>.09)this.solo.zoomed=true;
      if(this.solo.zoomed)this.adjust(gap,1.62);
      else if(this.span===null)this.adjust(gap,1.62);
      if(c.open&&!this.solo.zoomed&&!this.full&&this.model.example&&['atom','molecule'].includes(this.kind)){
        this.solo.since??=t;
        if(!this.swapHeld&&t-this.solo.since>=1200){this.switchModel();this.swapHeld=true;return}
      }else this.swapHeld=false;
      if(c.two||(!ok&&c.left>.5&&!c.point)){this.solo=this.span=null}
      else if(!ok&&c.point&&c.left>.49){
        this.solo.end??=t;
        if(t-this.solo.end>110)this.solo=this.span=null;
      }
      this.tip('Change the thumb–index gap to zoom  ·  V to release zoom');
      return;
    }
    this.swapHeld=false;
    this.span=null;
    if(this.detail&&c.two){
      this.aim.reset();
      if(this.finger){
        this.rot.y+=(this.finger.x-p.x)*8.4;
        this.rot.x+=(p.y-this.finger.y)*6.3;
      }
      this.finger=p;this.tip('Rotating  ·  Point to select');return;
    }
    this.finger=null;
    this.aim.update(h,c,t,{
      dwell:1050,
      pick:(x,y,target)=>{
        if(!this.detail)return null;
        if(target?.classList.contains('locator')){
          const box=target.getBoundingClientRect(),hit=target.pick(x-box.x,y-box.y,box);
          return hit?{...hit,locator:true}:null;
        }
        return target===$('detail')?this.model.pick(x,y):null;
      },
      activate:hit=>hit.locator?this.inspect(hit.kind,hit.index,false):this.activate(hit),
      highlight:hit=>{
        if(hit?.dataset?.z)this.select(elements[+hit.dataset.z-1]);
      }
    });
    const hit=this.aim.hover;
    if(this.aim.down)this.tip('Release to select');
    else if(hit?.dataset?.z)this.tip('Pinch or hold for '+this.chosen.name);
    else if(hit?.kind)this.tip('Pinch to inspect   /   '+(hit.symbol||particles[hit.kind]?.[0]||hit.kind)+(hit.index==null?'':'   '+(hit.index+1)));
    else this.tip();
  }
  frame(time,dt){
    if(!this.detail)return;
    this.scale+=(this.target-this.scale)*(this.span!=null?1:1-Math.exp(-dt*44));
    const paused=!!(this.frozen||this.aim.hover?.kind||this.aim.down);
    if(!paused&&!this.finger&&!this.drag&&this.span===null&&!this.full&&this.kind!=='orbital')this.rot.y+=dt*.16;
    this.model.frame(time/1000,this.scale,this.rot,this.kind==='molecule',paused);
  }
}
