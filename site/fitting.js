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
    this.tips=Array.from({length:5},()=>$('fitTargets').appendChild(document.createElement('span')));
    this.button.onclick=()=>this.toggle(!this.active);
    $('testPinch').onclick=()=>text($('testPinch'),'Click received   ·   '+(++this.testCount));
    $('recalibrate').onclick=()=>this.toggle(true,true);
    $('forgetFit').onclick=()=>{
      delete this.profiles[this.side];
      if(!window.check)saveProfiles(this.profiles);
      this.toggle(true,true);
    };
    this.toggle(false);
  }
  toggle(active,fresh=false){
    this.active=active;this.fresh=fresh;
    this.side=null;this.locked=false;this.last=-Infinity;this.cal=new Calibration();
    this.testCount=0;this.stopSince=null;text($('testPinch'),'Test pinch');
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
    const side=this.side||this.cal.side;
    const label=this.locked?side.toUpperCase()+'   /   '+(this.saved?'SAVED FIT':'SESSION FIT'):
      (side?side.toUpperCase()+'   /   ':'FIT   /   ')+('0'+(step+1))+' OF 04';
    text($('fitLabel'),label);text($('fitStatus'),title);text($('fitPrompt'),hint);
    if(this.guide.dataset.step!==String(step)){
      this.guide.dataset.step=step;
      this.steps.forEach((node,i)=>node.className=i<step?'done':i===step?'now':'');
    }
    this.guide.style.setProperty('--scan',360*progress+'deg');
    this.guide.style.setProperty('--scanWidth',(100*progress).toFixed(1)+'%');
  }
  missing(two=false){
    this.guide.classList.remove('contact');
    $('fitTargets').hidden=true;
    if(!this.active)return;
    this.cal.clear();
    this.stopSince=null;
    if(this.locked)this.show(4,two?'Dual fit':'Glove fitted',two?'Move both hands together or cross them. Return to one hand to enable control.':'Show your '+this.side.toLowerCase()+' hand to continue.',0);
    else this.show(this.phaseIndex(),two?'One hand at a time':'Show your hand',
      this.cal.side?'Bring your '+this.cal.side.toLowerCase()+' hand back into view.':'Face your palm toward the camera. Keep your wrist and fingertips visible.',0);
  }
  phaseIndex(){
    const c=this.cal;
    return c.phase==='palm'?0:c.phase==='point'?1:Math.min(3,2+c.contacts.length-(c.phase==='release'?1:0));
  }
  sample(h,t){
    if(!this.active)return;
    const raw=h.rawPose||classify(h.world,h.points,h.aspect);
    const c=this.cal;
    $('fitTargets').hidden=false;
    const k=Math.min(1,this.view.cam.aspect/h.aspect);
    this.tips.forEach((dot,i)=>{
      const p=h.points[i*4+4];
      dot.style.left=(50+(50-p.x*100)*h.aspect*k/this.view.cam.aspect)+'%';
      dot.style.top=(50+(p.y*100-50)*k)+'%';
    });
    if(!this.locked){
      if(raw.tucked){
        this.stopSince??=t;
        if(t-this.stopSince>1100){this.toggle(false);return}
      }else this.stopSince=null;
      const profile=c.sample(h,raw,t,this.view.cam.aspect);
      if(profile){
        this.profiles[h.side]=profile;
        this.saved=!window.check&&saveProfiles(this.profiles);
      }
      if(profile||!this.fresh&&c.side&&this.profiles[c.side]){
        this.side=c.side;this.locked=true;if(!profile)this.saved=true;
        document.body.classList.add('fitted');
      }
    }
    this.last=t;
    const pose=calibratedPose(raw,this.profiles[h.side]);
    const contact=touching(pose)&&!pose.tucked;
    this.guide.classList.toggle('contact',contact);
    if(this.locked){
      const selected=h.side===this.side;
      this.show(4,!selected?'Other hand':contact?'Pinch detected':'Glove fitted',
        !selected?'Select Refit to measure this hand.':'Try a click below. Hold a V for 1.5 seconds to control Windows.',
        Math.max(0,Math.min(1,(1-pose.left)/.68)));
      return;
    }
    const instructions={
      palm:['Open your palm','Center your palm in the ring. Spread your fingers and hold still.'],
      point:['Raise your index','Fold the last three fingers. Keep your thumb comfortably apart.'],
      pinch:['Touch fingertips','Touch thumb to index as you would to click. Hold briefly.'],
      release:['Release and point','Separate your thumb and index. Return to pointing.']
    };
    const [title,hint]=instructions[c.phase];
    this.show(this.phaseIndex(),title,c.hint||hint,c.progress);
  }
}
