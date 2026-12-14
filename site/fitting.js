import {classify} from './gestures.js';
import {Calibration,loadProfiles,saveProfiles,calibratedPose,touching} from './calibration.js';

const $=id=>document.getElementById(id);
const text=(node,value)=>{if(node.textContent!==value)node.textContent=value};
export function fitLandmark(p,aspect,cam){
  const h=2*cam.position.z*Math.tan(cam.fov*Math.PI/360)*Math.min(1,cam.aspect/aspect);
  const z=-p.z*aspect*h*.74, k=h*(1-z/cam.position.z);
  return [(.5-p.x)*aspect*k,(.5-p.y)*k,z];
}
// One shared transform for both skeletons. Equal camera coordinates must project
// to the same pixel even when the hands cross and their depth estimates differ.
export function sharedFrame(hands,screen,mini,mirror){
  const pts=hands.flatMap(h=>h.points);
  const ax=pts.map(p=>p.x),ay=pts.map(p=>p.y);
  const x0=Math.min(...ax),x1=Math.max(...ax),y0=Math.min(...ay),y1=Math.max(...ay);
  const aspect=hands[0].aspect;
  const scale=mirror?1:Math.min(2.3,(mini?.85:.49)*screen/(aspect*Math.max(.01,x1-x0)),(mini?.49:.64)/Math.max(.01,y1-y0));
  const sizes=hands.map(h=>{
    const p=h.points,d=(a,b)=>Math.hypot((p[a].x-p[b].x)*aspect,p[a].y-p[b].y);
    return Math.max(d(0,9),d(5,17)/(h.profile?.width||.73),.03);
  });
  const mean=(sizes[0]+sizes[1])/2;
  return hands.map((h,i)=>({
    x:mirror?.5:(x0+x1)/2,y:mirror?.5:(y0+y1)/2,scale,
    aspect:mirror?aspect:screen,dx:mirror?1:aspect/screen,
    offset:mirror?0:mini?-.05:-.025,
    depth:Math.max(-.15,Math.min(.15,.6*(mean-sizes[i])/mean))
  }));
}
export function projectHand(h,cam,frame){
  return h.points.map(p=>{
    if(!frame)return fitLandmark(p,h.aspect,cam);
    return fitLandmark({
      x:.5+(p.x-frame.x)*frame.scale*frame.dx,
      y:.5+frame.offset+(p.y-frame.y)*frame.scale,
      z:(p.z*frame.scale*frame.dx+frame.depth/frame.aspect)
    },frame.aspect,cam);
  });
}
export class Fitting{
  constructor(view){
    this.view=view;
    this.profiles=window.check?{}:loadProfiles();
    this.guide=$('fitGuide');
    this.button=$('fitToggle');
    this.mirror=$('mirror');
    this.ctx=this.mirror.getContext('2d',{alpha:false});
    this.steps=[...this.guide.querySelectorAll('li')];
    this.tips=Array.from({length:10},()=>$('fitTargets').appendChild(document.createElement('span')));
    this.button.onclick=()=>this.toggle(!this.active);
    $('testPinch').onclick=()=>text($('testPinch'),'Click received   ·   '+(++this.testCount));
    $('recalibrate').onclick=()=>this.toggle(true,true);
    $('forgetFit').onclick=()=>{
      for(const side of this.required)delete this.profiles[side];
      if(!window.check)saveProfiles(this.profiles);
      this.toggle(true,true);
    };
    this.toggle(false);
  }
  toggle(active,fresh=false){
    this.active=active;this.fresh=fresh;
    this.locked=false;this.last=-Infinity;this.required=new Set();
    this.cals={Left:new Calibration(),Right:new Calibration()};
    this.finished=new Set();this.progress=0;this.singleSince=null;
    this.guide.classList.remove('paired');
    this.testCount=0;this.stopSince=null;this.saved=false;text($('testPinch'),'Test pinch');
    this.view.fitted=this.view.other.fitted=active;
    this.view.field.visible=!active;
    for(const v of [this.view,this.view.other]){v.liveTo=0;v.root.visible=!active}
    document.body.classList.toggle('fitting',active);
    document.body.classList.remove('fitted');
    this.button.textContent=active?'Exit fit':'Fit glove';
    this.button.setAttribute('aria-pressed',String(active));
    if(!active){this.mirror.width=1;this.mirror.hidden=true}
    this.missing();
  }
  present(image){
    if(!this.active||!image)return;
    if(this.mirror.width!==image.width||this.mirror.height!==image.height){
      this.mirror.width=image.width;this.mirror.height=image.height;
    }
    this.ctx.drawImage(image,0,0);
    this.mirror.hidden=false;
  }
  prepare(h){
    h.profile=this.profiles[h.side];
    h.rawPose=classify(h.world,h.points,h.aspect);
    h.pose=calibratedPose(h.rawPose,h.profile);
    return h.pose;
  }
  show(step,title,hint,progress){
    const side=this.required.size===2?'BOTH HANDS':[...this.required][0]?.toUpperCase()||'FIT';
    text($('fitLabel'),side+'   /   '+(this.locked?(this.saved?'SAVED FIT':'SESSION FIT'):'0'+(step+1)+' OF 04'));
    text($('fitStatus'),title);text($('fitPrompt'),hint);
    if(this.guide.dataset.step!==String(step)){
      this.guide.dataset.step=step;
      this.steps.forEach((node,i)=>node.className=i<step?'done':i===step?'now':'');
    }
    this.progress=progress;
    this.guide.style.setProperty('--scan',360*progress+'deg');
    this.guide.style.setProperty('--scanWidth',(100*progress).toFixed(1)+'%');
  }
  missing(){
    if(!this.active)return;
    this.guide.classList.remove('contact');
    $('fitTargets').hidden=true;
    this.stopSince=null;
    for(const c of Object.values(this.cals))c.clear();
    if(this.locked)this.show(4,'Gloves ready','Return either hand to the camera.',0);
    else this.show(0,'Show your palms','Use one hand or both together. Keep wrists and fingertips in view.',0);
  }
  phaseIndex(c){
    return c.phase==='palm'?0:c.phase==='point'?1:Math.min(3,2+c.contacts.length-(c.phase==='release'?1:0));
  }
  sample(input,t){
    if(!this.active)return;
    const list=Array.isArray(input)?input:[input];
    if(!list.length){this.missing();return}
    const dual=list.length===2;
    if(dual){
      this.singleSince=null;
      for(const h of list)if(!this.required.has(h.side)){
        this.required.add(h.side);
        if(!this.profiles[h.side]||this.fresh)this.locked=false;
        else if(this.locked)this.finished.add(h.side);
      }
    }else if(!this.locked){
      this.singleSince??=t;
      if(!this.required.size||t-this.singleSince>1400)this.required=new Set([list[0].side]);
    }
    const paired=this.required.size===2;
    this.guide.classList.toggle('paired',paired);
    if(!this.locked){
      document.body.classList.remove('fitted');
      if(list.every(h=>h.rawPose?.tucked)){
        this.stopSince??=t;
        if(t-this.stopSince>1100){this.toggle(false);return}
      }else this.stopSince=null;
      for(const h of list){
        const side=h.side,c=this.cals[side];
        if(!c||this.finished.has(side)||!this.required.has(side))continue;
        const profile=c.sample(h,h.rawPose||classify(h.world,h.points,h.aspect),t,this.view.cam.aspect,paired);
        if(profile){
          this.profiles[side]=profile;
          this.saved=!window.check&&saveProfiles(this.profiles);
        }
        if(profile||!this.fresh&&c.side&&this.profiles[side]){
          this.finished.add(side);
          if(!profile)this.saved=true;
        }
      }
      this.locked=[...this.required].every(side=>this.finished.has(side));
      if(this.locked)document.body.classList.add('fitted');
    }
    this.last=t;
    $('fitTargets').hidden=false;
    let strength=0;
    this.tips.forEach((dot,i)=>{
      const h=list[Math.floor(i/5)],finger=i%5;
      const contact=h&&touching(h.pose)&&!h.pose.tucked;
      dot.hidden=!h||this.locked&&(!contact||finger>1);
      if(dot.hidden)return;
      const k=Math.min(1,this.view.cam.aspect/h.aspect),p=h.points[finger*4+4];
      dot.style.left=(50+(50-p.x*100)*h.aspect*k/this.view.cam.aspect)+'%';
      dot.style.top=(50+(p.y*100-50)*k)+'%';
      dot.classList.toggle('touch',!!contact&&finger<2);
    });
    for(const h of list)strength=Math.max(strength,Math.min(1,(1-h.pose.left)/.68));
    const pending=[];
    for(const side of this.required){
      const c=this.cals[side],done=this.finished.has(side);
      const present=list.some(h=>h.side===side);
      const label=done?'Ready':!present?'Waiting':{palm:'Palm',point:'Point',pinch:'Pinch',release:'Release'}[c.phase];
      text($('fit'+side),side+'   /   '+label);
      if(!done)pending.push({side,c,present,order:this.phaseIndex(c)*2+(c.phase==='release'?1:0)});
    }
    if(this.locked){
      const other=list.some(h=>!this.finished.has(h.side));
      this.show(4,other?'Other hand':strength===1?'Pinch detected':paired?'Gloves fitted':'Glove fitted',
        other?'Select Refit to measure this hand.':'Try a click below. Hold a V with one hand for 1.5 seconds to control Windows.',strength);
      return;
    }
    pending.sort((a,b)=>a.order-b.order);
    const {c,side,present}=pending[0];
    const instructions={
      palm:paired?['Open both palms','Hold your palms apart at mid-height. Keep both wrists visible.']:['Open your palm','Center your palm in the ring. Spread your fingers and hold still.'],
      point:['Raise your index','Fold the last three fingers. Keep your thumb comfortably apart.'],
      pinch:['Touch fingertips','Touch thumb to index. Hold briefly.'],
      release:['Release and point','Separate thumb and index. Return to pointing.']
    };
    const [title,hint]=instructions[c.phase];
    const together=paired&&pending.length===2&&pending[0].order===pending[1].order;
    this.show(this.phaseIndex(c),!present?'Show your '+side.toLowerCase()+' hand':title,
      !present?'Bring it back to finish both fits.':(paired?(together?'Both hands. ':side+' hand. '):'')+(c.hint||hint),
      together?Math.min(c.progress,pending[1].c.progress):c.progress);
  }
}
