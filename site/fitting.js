import {classify} from './gestures.js';

// The same containment transform as the mirrored video behind the WebGL canvas.
export function fitLandmark(p,aspect,cam){
  const h=2*cam.position.z*Math.tan(cam.fov*Math.PI/360)*Math.min(1,cam.aspect/aspect);
  const z=-p.z*aspect*h*.74, k=h*(1-z/cam.position.z);
  return [(.5-p.x)*aspect*k,(.5-p.y)*k,z];
}
export class Fitting{
  constructor(view){
    this.view=view;
    this.guide=document.getElementById('fitGuide');
    this.label=document.getElementById('fitStatus');
    this.button=document.getElementById('fitToggle');
    this.button.onclick=()=>this.toggle(!this.active);
    this.toggle(false);
  }
  toggle(active){
    this.active=active;
    this.locked=false;this.since=null;this.last=0;
    this.view.fitted=this.view.other.fitted=active;
    this.view.field.visible=!active;
    for(const v of [this.view,this.view.other]){v.liveTo=0;v.root.visible=!active}
    document.body.classList.toggle('fitting',active);
    document.body.classList.remove('fitted');
    this.button.textContent=active?'Exit fit':'Fit glove';
    this.button.setAttribute('aria-pressed',String(active));
    this.progress(0);
  }
  progress(v){
    this.guide.style.setProperty('--scan',360*v+'deg');
    this.label.textContent=this.locked?'Glove fitted   /   Hold a V for 1.5 s to control Windows':
      v?'Hold steady   /   '+Math.round(v*100)+'%':'Center your open palm in the ring';
  }
  sample(h,t){
    if(!this.active||this.locked)return;
    if(t-this.last>220)this.since=null;
    this.last=t;
    const p=h.points,dx=(.5-(p[0].x+p[9].x)/2)*h.aspect,dy=.5-(p[0].y+p[9].y)/2;
    const centered=Math.hypot(dx,dy)*Math.min(1,this.view.cam.aspect/h.aspect)<.137;
    if(centered&&classify(h.world,p,h.aspect).open)this.since??=t;
    else this.since=null;
    const v=this.since===null?0:Math.min(1,(t-this.since)/1000);
    if(v>=1){this.locked=true;document.body.classList.add('fitted')}
    this.progress(v);
  }
}
