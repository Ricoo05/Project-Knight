import * as T from './lib/three.module.min.js';
import {lightRig} from './finish.js';
import {projectHand} from './fitting.js';
import {armKit,palmKit,rotor,fingerKit,palette,schemes,uni} from './metal.js';
const V=T.Vector3,Q=T.Quaternion,clamp=T.MathUtils.clamp;
const axis=new V(0,1,0),starts=[1,5,9,13,17];
const lengths=[[.376,.351,.302],[.481,.32,.249],[.508,.36,.267],[.478,.335,.252],[.373,.242,.211]];
const widths=[.134,.117,.121,.112,.097];
const bases=[[-.305,.242,.061],[-.355,.909,.016],[-.116,.975,-.006],[.121,.939,-.005],[.335,.846,.037]];
function orientation(y,x){
  const z=new V().crossVectors(x,y).normalize();
  if(z.lengthSq()<.0001)return new Q().setFromUnitVectors(axis,y);
  return new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(new V().crossVectors(y,z).normalize(),y,z));
}
function glow(){
  let img=document.createElement('canvas');img.width=img.height=256;
  let ctx=img.getContext('2d'),g=ctx.createRadialGradient(128,128,0,128,128,128);
  for(let [i,a] of [[0,1],[.12,.68],[.22,.4],[.42,.107],[.66,.042],[1,0]])g.addColorStop(i,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,256,256);return new T.CanvasTexture(img);
}
export class Gauntlet{
  constructor(canvas){
    this.r=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
    this.r.setClearColor(0x000000,0);
    this.sc=new T.Scene();
    this.cam=new T.PerspectiveCamera(30,1,.1,50);this.cam.position.z=7.3;
    this.root=new T.Group();this.sc.add(this.root);
    this.palm=palmKit(); this.arm=armKit();
    this.root.add(this.palm,this.arm);
    lightRig(this.r,this.sc,this.palm);
    this.rot=rotor();this.rot.position.set(0,.493,.329);this.palm.add(this.rot);
    this.bones=lengths.map((a,i)=>a.map((l,j)=>{
      const obj=fingerKit(l,widths[i]*(1-j*.065),j,i===0);
      this.root.add(obj); return obj;
    }));
    const map=glow();
    const light=(parent,x,y,z,w,h,opacity)=>{
      let mat=new T.SpriteMaterial({map,blending:T.AdditiveBlending,transparent:true,depthWrite:false,opacity});
      let obj=new T.Sprite(mat);obj.renderOrder=4;obj.scale.set(w,h,1);obj.position.set(x,y,z);parent.add(obj);return obj;
    };
    this.lamp=light(this.palm,0,.493,.385,1.66,1.66,.96);
    this.flare=light(this.palm,0,.493,.36,2.46,.045,.83);
    this.tips=this.bones.map((b,i)=>light(b[2],0,lengths[i][2]*.59,widths[i]*1.05,.19,.19,.36));
    const a=[];
    for(let i=0;i<830;i++)a.push((Math.random()-.5)*6,(Math.random()-.5)*5,-Math.random()*3.7);
    let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(a,3));
    this.field=new T.Points(g,new T.PointsMaterial({size:.011,opacity:.38,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
    this.sc.add(this.field);
    this.liveTo=0;this.curl=[0,0,0,0,0];this.zoom=1;
    this.tgt=new V();this.pos=new V();this.energy=0;this.side=1;
    this.raw=[];this.u=[];this.resize();this.look(0);
    const other=this.other=Object.create(Gauntlet.prototype);
    other.root=this.root.clone();other.cam=this.cam;
    this.sc.add(other.root);other.root.visible=false;
    [other.palm,other.arm]=other.root.children;
    other.rot=other.palm.children[this.palm.children.indexOf(this.rot)];
    other.lamp=other.palm.children[this.palm.children.indexOf(this.lamp)];
    other.flare=other.palm.children[this.palm.children.indexOf(this.flare)];
    other.bones=this.bones.map(parts=>parts.map(obj=>other.root.children[this.root.children.indexOf(obj)]));
    Object.assign(other,{raw:[],u:[],liveTo:0,zoom:1,tgt:new V(),side:-1,energy:0});
  }
  look(i){
    palette(i);for(let o of [this.lamp,this.flare,this.field,...this.tips])o.material.color.setHex(schemes[i][3]);
  }
  resize(){
    let w=innerWidth,h=innerHeight;
    this.ratio=Math.min(1.5,devicePixelRatio,Math.sqrt(2200000/(w*h)));
    this.r.setPixelRatio(this.ratio);this.r.setSize(w,h,false);
    this.cam.aspect=w/h;this.cam.updateProjectionMatrix();
  }
  track(data,arm,time,frame){
    const p=data.points,w=data.world;
    if(!w||!w.length)return;
    const aspect=data.aspect;
    const d=(a,b)=>Math.hypot((p[a].x-p[b].x)*aspect,p[a].y-p[b].y);
    let span=Math.max(.03,(d(0,9)+d(5,17)*1.34)/2);
    let scale=new V(w[9].x,w[9].y,w[9].z).distanceTo(new V(w[0].x,w[0].y,w[0].z));
    if(scale<.018)return;
    this.anchored=!!(frame||this.fitted);
    let raw=this.anchored?null:w.map((t,i)=>{
      let local=new V(w[0].x-t.x,w[0].y-t.y,w[0].z-t.z).divideScalar(scale);
      const image=new V((p[0].x-p[i].x)*aspect,p[0].y-p[i].y,(p[0].z-p[i].z)*aspect).divideScalar(span);
      return local.lerp(image,.24);
    });
    this.profile=data.profile;
    if(this.anchored){
      const xyz=projectHand(data,this.cam,frame).map(q=>new V(...q));
      const dt=time-this.sampleTime;
      const next=xyz[0].clone();
      this.lead??=new V();
      if(this.wrist&&dt>6&&dt<95&&this.owner===data.side&&!data.estimated){
        const change=next.clone().sub(this.wrist);
        this.lead.copy(change).multiplyScalar(1/dt).clampLength(0,.005);
      }else this.lead.set(0,0,0);
      this.wrist=next;
      this.owner=data.side;this.sampleTime=time;
      this.fitScale=Math.max(.03,xyz[0].distanceTo(xyz[9]));
      raw=xyz.map(q=>q.sub(this.wrist).divideScalar(this.fitScale));
    }
    if(!this.raw.length||time>this.liveTo+80){
      this.side=data.side==='Left'?-1:1;this.newSide=0;
      this.raw=raw;this.u=raw.map(x=>x.clone());
    } else {
      let next=data.side==='Left'?-1:1;
      this.newSide=next===this.side?0:this.newSide+1;
      if(this.newSide>=6){this.side=next;this.newSide=0;}
      if(this.anchored){
        if(this.lastAnchor&&this.side===(data.side==='Left'?-1:1)){
          for(let i=1;i<raw.length;i++){
            const gap=this.raw[i].distanceTo(raw[i]);
            if(gap<.05)raw[i].lerp(this.raw[i],.54*(1-gap/.05));
          }
        }
        this.raw=raw;
      }
      else for(let i=0;i<raw.length;i++)this.raw[i].lerp(raw[i],clamp(.45+this.raw[i].distanceTo(raw[i])*3,.43,.94));
    }
    this.lastAnchor=this.anchored;
    this.liveTo=data.estimated?data.expires:time+(this.fitted?200:330);
    const mx=1-(p[0].x+p[9].x)*.5,my=(p[0].y+p[9].y)*.5;
    this.mx=mx;
    this.tgt.set(clamp((mx-.5)*this.cam.aspect*1.7,-.86,.86),clamp((.52-my)*2.02,-.55,.34),0);
    this.liveZoom=clamp(.70+span*.89,.775,1.008);
    this.elbow=null;
    if(arm){
      const candidates=arm.filter(a=>a.conf>.46).map(a=>({...a,dist:Math.hypot((a.w.x-p[0].x)*aspect,a.w.y-p[0].y)})).sort((a,b)=>a.dist-b.dist);
      const a=candidates[0];
      if(a&&a.dist<.265){
        let v=new V((a.e.x-p[0].x)*aspect,a.e.y-p[0].y,(a.e.z-a.w.z)*aspect*.58);
        if(v.length()>.085)this.elbow=v.normalize();
      }
    }
  }
  frame(t,dt,mini,charge,pair=0) {
    let live=t*1000<this.liveTo;
    this.root.visible=!this.fitted||live;
    let s=1-Math.exp(-dt*69),a=1-Math.exp(-dt*49);
    let targetQ, foreQ,dirs=lengths.map(()=>[]),stretch=lengths.map(()=>[1,1,1]);
    const idleX=new V(1,0,0);
    const anchored=this.anchored&&live;
    if(anchored)s=1;
    if(live){
      this.u.forEach((v,i)=>v.lerp(this.raw[i],s));
      const p=this.u;
      let y=p[9].clone().add(p[13]).normalize(), x=p[17].clone().sub(p[5]).multiplyScalar(this.side).normalize();
      targetQ=orientation(y,x);
      const n=new V(0,0,1).applyQuaternion(targetQ);
      let f=this.elbow?.clone() || y.clone().lerp(new V(-.1*this.side,.89,.34),.43).normalize();
      foreQ=orientation(f,x);
      for(let i=0;i<5;i++){
        let at=starts[i],guide=idleX.clone().applyQuaternion(targetQ);
        if(i===0)guide=n.clone().multiplyScalar(this.side).negate();
        for(let j=0;j<3;j++){
          let b=p[at+j+1].clone().sub(p[at+j]);
          stretch[i][j]=anchored?Math.max(.001,b.length()/lengths[i][j]):clamp(.55+.45*b.length()/lengths[i][j],.81,1.17);
          let q=orientation(b.normalize(),guide);
          guide=idleX.clone().applyQuaternion(q);
          dirs[i].push(q);
        }
      }
    } else {
      targetQ=new Q().setFromEuler(new T.Euler(.026+.09*Math.sin(t*.77),.46+.227*Math.sin(t*.52),.296+.062*Math.cos(t*.52),'ZXY'));
      foreQ=new Q().setFromEuler(new T.Euler(.32,.56+.16*Math.sin(t*.52),.39+.052*Math.sin(t*.69),'ZXY'));
      for(let i=0;i<5;i++)for(let j=0;j<3;j++){
        let flex=.025*Math.sin(t*1.74+i*.51)+.082*(.5+.5*Math.sin(t*.98+i))**4;
        let curl=(i===0?.053:.016)+[.03,.162,.145,.217,.271][i]*j+flex*(j+1)+.026*i;
        let rot=new Q().setFromEuler(new T.Euler(curl,i===0?-.91:0,[.965,.233,.063,-.149,-.33][i]+(i===0?.15:.035)*Math.sin(t*.92+i*.4),'ZXY'));
        dirs[i].push(targetQ.clone().multiply(rot));
      }
    }
    let fade=live?s:1-Math.exp(-dt*4.7);
    this.palm.quaternion.slerp(targetQ,fade);
    this.arm.quaternion.slerp(foreQ,live?a:fade);
    this.zoom+=((pair?(mini?.432:live?.664:.786):live?this.liveZoom:1)-this.zoom)*a;
    let z=mini&&!pair?.685:this.zoom;
    this.root.scale.setScalar(z);
    let center=live&&!mini?this.tgt.clone():new V(mini?0:.092,mini?-.058:-.246+.037*Math.sin(t*.81),0);
    if(pair&&!live){
      this.root.scale.x=z*pair;
      center.x=pair*Math.min(this.cam.aspect*.535,.91);
      center.y=-.08+.041*Math.sin(t*.81);
    }
    if(live&&!anchored){
      const box=new T.Box3().setFromPoints(this.u);
      let centerPalm=new V(0,.49,0).applyQuaternion(this.palm.quaternion);
      const lim=mini?1.26:this.cam.aspect*(innerWidth<1140?.83:.94);
      const high=mini?1.34:1.404,low=mini?1.12:1.464;
      center.x=clamp(center.x,-lim-(box.min.x-centerPalm.x)*z,lim-(box.max.x-centerPalm.x)*z);
      center.y=clamp(center.y,-low-(box.min.y-centerPalm.y)*z,high-(box.max.y-centerPalm.y)*z);
    }
    center.sub(new V(0,.49,0).applyQuaternion(this.palm.quaternion).multiply(this.root.scale));
    this.root.position.lerp(center,live?a:fade);
    if(anchored){
      this.root.scale.setScalar(this.fitScale);
      this.root.position.copy(this.wrist);
      const age=clamp(t*1000-this.sampleTime,0,45);
      this.root.position.addScaledVector(this.lead,Math.min(age,13)*Math.max(0,(45-age)/32));
    }
    const side=live?this.side:1;
    const shape=anchored&&this.profile;
    const width=shape?clamp(shape.width/.69,.8,1.32):1;
    this.palm.scale.set(width,1,Math.sqrt(width));
    this.arm.scale.set(Math.sqrt(width),1,Math.sqrt(width));
    for(let i=0;i<5;i++){
      let base=new V(...bases[i]);base.x*=side;base.applyQuaternion(this.palm.quaternion);
      if(live)base.lerp(this.u[starts[i]],anchored?1:.26);
      let finger=base;
      for(let j=0;j<3;j++){
        let b=this.bones[i][j]; b.position.lerp(finger,j===0?fade:1);
        const size=shape?clamp(.58*width+.42*shape.lengths[i*3+j]/lengths[i][j],.78,1.32):1;
        b.scale.x=b.scale.z=size;
        b.quaternion.slerp(dirs[i][j],fade);
        b.scale.y+=(stretch[i][j]-b.scale.y)*fade;
        finger=new V(0,lengths[i][j]*b.scale.y,0).applyQuaternion(b.quaternion).add(b.position);
      }
    }
    this.rot.rotation.z=t*.69;
    if(!this.other)return;
    this.other.root.visible=!!pair;
    if(pair)this.other.frame(t,dt,mini,charge,-pair);
    this.field.rotation.z=t*.024;this.field.position.y=Math.sin(t*.36)*.223;
    uni.time.value=t;
    this.energy+=((charge||0)-this.energy)*a;uni.energy.value=this.energy;
    const pulse=.67+.07*Math.sin(t*3.9)+this.energy*.65;
    this.lamp.material.opacity=pulse;this.lamp.scale.setScalar(1.65+this.energy*.76);
    this.flare.scale.x=1.76+pulse*.8;
    // React to sustained frame pressure without changing camera coordinates.
    this.average=(this.average||.016)*.94+Math.min(.05,dt)*.06;
    if(t>(this.adjustAfter||0)){
      const ratio=this.r.getPixelRatio();
      const goal=this.average>.021?Math.max(Math.min(.72,this.ratio),ratio*.84):
        this.average<.0176?Math.min(this.ratio,ratio*1.08):ratio;
      if(Math.abs(goal-ratio)>.03)this.r.setPixelRatio(goal);
      this.adjustAfter=t+1.6;
    }
    this.r.shadowMap.autoUpdate=false;
    this.r.shadowMap.needsUpdate=!pair||!live||this.shadowSample!==this.sampleTime;
    this.shadowSample=this.sampleTime;
    this.r.render(this.sc,this.cam);
  }
}
