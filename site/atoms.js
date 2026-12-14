import * as T from './lib/three.module.min.js';
import {interior,electronCloud} from './matter.js';

const tau=2*Math.PI;
const swatch={H:0xd9f5ff,C:0x547696,N:0x428cff,O:0xff4937,F:0x50e6aa,Cl:0x72f782,Br:0xd85d32,I:0xd884ff,S:0xffbf28,B:0xfa9776,Si:0xd49e72,P:0xff7d29,Fe:0xee7438,Xe:0x59cdfd};
const tetra=[[1,1,1],[-1,-1,1],[-1,1,-1],[1,-1,-1]];
const octa=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const tri=[[1,0,0],[-.5,.866,0],[-.5,-.866,0]];
function radial(label,formula,atom,mate,dirs){
  return {label,formula,atoms:[[atom,0,0,0],...dirs.map(d=>[mate,...new T.Vector3(...d).normalize().toArray()])],bonds:dirs.map((_,i)=>[0,i+1])};
}
export function molecule(symbol){
  switch(symbol){
    case 'H':case 'O':return radial('Water','H₂O','O','H',[[.79,-.612,0],[-.79,-.612,0]]);
    case 'C':return radial('Carbon dioxide','CO₂','C','O',octa.slice(0,2));
    case 'N':return radial('Ammonia','NH₃','N','H',tri.map(([x,z])=>[x,-.38,z]));
    case 'Si':return radial('Silane','SiH₄','Si','H',tetra);
    case 'B':return radial('Boron trifluoride','BF₃','B','F',tri);
    case 'S':return radial('Sulfur hexafluoride','SF₆','S','F',octa);
    case 'P':return radial('Phosphine','PH₃','P','H',tri.map(([x,z])=>[x,-.66,z]));
    case 'Xe':return radial('Xenon difluoride','XeF₂','Xe','F',octa.slice(0,2));
    case 'F':case 'Cl':case 'Br':case 'I':return radial('Diatomic molecule',symbol+'₂',symbol,symbol,[[1,0,0]]);
    case 'Fe':{
      const dirs=[...tri,[0,0,1],[0,0,-1]],m=radial('Iron pentacarbonyl','Fe(CO)₅','Fe','C',dirs);
      dirs.forEach((d,i)=>{m.atoms.push(['O',...d.map(v=>v*1.65)]);m.bonds.push([i+1,i+6])});
      return m;
    }
    default:return null;
  }
}
function haloMap(){
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64);
  for(const [x,v] of [[0,1],[.15,.62],[.3,.23],[.64,.045],[1,0]])g.addColorStop(x,'rgba(255,255,255,'+v+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return new T.CanvasTexture(c);
}
function cluster(mass){
  const pts=[];
  // A close-packed lattice clipped to a ball, centered on the selected nucleons.
  for(let x=-6;x<=6;x++)for(let y=-6;y<=6;y++)for(let z=-6;z<=6;z++){
    if((x+y+z)%2===0)pts.push(new T.Vector3(x,y,z));
  }
  pts.sort((a,b)=>a.lengthSq()-b.lengthSq());
  pts.length=mass;
  const center=pts.reduce((v,p)=>v.add(p),new T.Vector3()).multiplyScalar(1/mass);
  return pts.map(p=>p.sub(center));
}
function path(group,r,angle,start,opacity,color){
  const pts=[];
  const count=angle>5?180:20;
  for(let i=0;i<=count;i++){
    const a=start+angle*i/count;
    pts.push(new T.Vector3(Math.cos(a)*r,Math.sin(a)*r,0));
  }
  const line=new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false,blending:T.AdditiveBlending}));
  group.add(line);return line;
}
export class Assembly{
  constructor(view){
    this.view=view;
    this.scene=new T.Scene();
    this.scene.add(new T.HemisphereLight(0xb6dfff,0x384261,1.3));
    for(let [color,x,y,z,intensity] of [[0xffdeb7,-2,3,4,3.4],[0x71deff,1,2,-3,6.3],[0xff7033,-4,-3,-1,2.6]]){
      let light=new T.DirectionalLight(color,intensity);light.position.set(x,y,z);this.scene.add(light);
    }
    this.halo=haloMap();
    this.sphere=new T.SphereGeometry(1,32,24);
    this.ray=new T.Raycaster();
    this.ray.params.Line.threshold=.055;
    this.ballMaterial=new T.MeshPhysicalMaterial({roughness:.31,metalness:.32,clearcoat:.65});
    this.electronMaterial=new T.MeshBasicMaterial({color:0xe0ffff,toneMapped:false});
    this.beams=new T.MeshStandardMaterial({color:0x88ccdb,metalness:.45,roughness:.35});
    this.sparks=[];
    for(let i=0;i<1900;i++){
      const az=i*2.39996323,e=i*13.2577,r=.57+Math.pow((i*.31337)%1,.82)*1.23;
      this.sparks.push(Math.cos(az)*Math.cos(e)*r,Math.sin(az)*Math.cos(e)*r,Math.sin(e)*r);
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.sparks,3));
    this.cloud=new T.Points(g,new T.PointsMaterial({transparent:true,opacity:.47,blending:T.AdditiveBlending,color:0x62e7ff,size:.012,depthWrite:false}));
    this.scene.add(this.cloud);
    this.root=new T.Group();this.scene.add(this.root);
  }
  light(parent,color,size,opacity){
    const m=new T.SpriteMaterial({map:this.halo,color,opacity,depthWrite:false,transparent:true,blending:T.AdditiveBlending,toneMapped:false});
    const obj=new T.Sprite(m);
    obj.scale.setScalar(size);parent.add(obj);return obj;
  }
  balls(parent,positions,colors,radii){
    const obj=new T.InstancedMesh(this.sphere,this.ballMaterial,positions.length);
    positions.forEach((p,i)=>{
      const r=radii[i];
      obj.setMatrixAt(i,new T.Matrix4().makeScale(r,r,r).setPosition(p));
      obj.setColorAt(i,new T.Color(colors[i]));
    });
    parent.add(obj);return obj;
  }
  register(mesh,items){
    mesh.userData.items=items;this.picks.push(mesh);
  }
  pick(x,y){
    if(!this.main)return;
    this.ray.setFromCamera({x:2*x/innerWidth-1,y:1-2*y/innerHeight},this.view.cam);
    const hits=this.ray.intersectObjects(this.picks.filter(obj=>{
      for(let node=obj;node;node=node.parent)if(node===this.main)return true;
      return false;
    }),false);
    const h=hits.find(v=>v.object.isInstancedMesh)||hits[0];
    return h?.object.userData.items[h.instanceId??0];
  }
  clear(group){
    group.traverse(o=>{
      if(o.isInstancedMesh)o.dispose();
      if(o.geometry&&o.geometry!==this.sphere&&!o.isSprite)o.geometry.dispose();
      if(o.isLine||o.isSprite||o.isPoints)o.material.dispose();
    });
    group.clear();
  }
  build(el){
    this.clear(this.root);
    this.main=null;this.picks=[];
    this.focus=new T.Group();this.root.add(this.focus);
    this.atomic=new T.Group();this.chemical=new T.Group();this.core=new T.Group();
    this.root.add(this.atomic,this.chemical);this.atomic.add(this.core);
    this.orbits=[];
    const pts=cluster(el.mass),colors=[],r=.19/Math.pow(el.mass,.236);
    let protons=0,neutrons=0;
    this.nucleons=[];
    for(let i=0;i<el.mass;i++){
      colors.push(Math.floor((i+1)*el.z/el.mass)>Math.floor(i*el.z/el.mass)?0xff5728:0x5f92ba);
      this.nucleons.push(colors[i]===0xff5728?{kind:'proton',index:protons++}:{kind:'neutron',index:neutrons++});
      pts[i].multiplyScalar(r*1.378);
    }
    this.nuclear={pts,colors,r};
    this.register(this.balls(this.core,pts,colors,pts.map(()=>r)),pts.map(()=>({kind:'nucleus'})));
    this.light(this.atomic,0xff541a,1.44,.39);
    const n=el.shells.length;
    el.shells.forEach((num,i)=>{
      const radius=n===1?1.15:.58+i*(.84/(n-1));
      const ring=new T.Group();
      ring.rotation.set(.42+.36*Math.sin(i*2+1.7),.55*Math.cos(i*1.5),i*1.23);
      this.atomic.add(ring);
      const color=i%3===2?0xffb35f:0x64eaff;
      path(ring,radius,tau,0,.62,color);
      path(ring,radius+.008,tau,0,.20,color);
      const motion=new T.Group();ring.add(motion);
      const electrons=new T.InstancedMesh(this.sphere,this.electronMaterial,num);
      motion.add(electrons);
      this.register(electrons,Array.from({length:num},(_,index)=>({kind:'orbital',shell:i+1,index})));
      const size=num<10?.033:.021;
      for(let j=0;j<num;j++){
        const angle=tau*j/num;
        const p=new T.Vector3(Math.cos(angle)*radius,Math.sin(angle)*radius,0);
        electrons.setMatrixAt(j,new T.Matrix4().makeScale(size,size,size).setPosition(p));
        this.light(motion,color,size*11,.95).position.copy(p);
      }
      // A single fine arc traces the leading electron in each rotating ring.
      path(motion,radius,.59,-.59,.93,0xb6ffff);
      this.orbits.push({motion,ring,speed:(i%2?-1:1)*(1.03+2.3/(i+1))});
    });
    this.example=molecule(el.symbol);
    if(this.example){
      const coords=this.example.atoms.map(([,x,y,z])=>new T.Vector3(x,y,z));
      const center=new T.Box3().setFromPoints(coords).getCenter(new T.Vector3());
      coords.forEach(p=>p.sub(center));
      const k=1.14/Math.max(...coords.map(q=>q.length()));
      coords.forEach(p=>p.multiplyScalar(k));
      const radii=this.example.atoms.map(([s])=>el.symbol==='Fe'?(s==='Fe'?.26:.155):s==='H'?.205:.27);
      const atoms=this.balls(this.chemical,coords,this.example.atoms.map(([s])=>swatch[s]),radii);
      this.register(atoms,this.example.atoms.map(([symbol],index)=>({kind:'atom',symbol,index})));
      for(let [a,b] of this.example.bonds){
        let d=coords[b].clone().sub(coords[a]);
        let rod=new T.Mesh(new T.CylinderGeometry(.049,.049,d.length(),18),this.beams);
        rod.position.copy(coords[a]).lerp(coords[b],.5);
        rod.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());
        this.chemical.add(rod);
      }
      this.light(this.chemical,0x42c8ff,2,.28);
    }
    this.basePicks=this.picks.length;
  }
  inspect(kind,sub){
    this.clear(this.focus);this.picks.length=this.basePicks;this.main=null;
    this.kind=kind;
    if(kind==='nucleus'){
      const {pts,colors,r}=this.nuclear;
      const k=1.3/(Math.max(...pts.map(p=>p.length()))*1.21+r);
      const mesh=this.balls(this.focus,pts.map(p=>p.clone().multiplyScalar(1.21*k)),colors,pts.map(()=>k*r));
      this.register(mesh,this.nucleons);
      this.light(this.focus,0xff663d,3.3,.32);
    }else if(kind==='orbital')electronCloud(this.focus,sub);
    else if(!['atom','molecule'].includes(kind))interior(this,this.focus,kind);
  }
  frame(t,scale,rot,moleculeMode,paused=false){
    this.cloud.rotation.set(.13*t,.047*t,.012*t);
    this.cloud.scale.setScalar(.85+scale*.21);
    this.cloud.material.opacity=this.kind==='orbital'?.09:.42;
    this.clock=(this.clock||0)+(paused?0:Math.min(.1,t-(this.lastTime??t)));
    this.lastTime=t;
    t=this.clock;
    this.core.rotation.set(t*.14,t*.36,t*.019);
    this.orbits.forEach(({motion,ring,speed},i)=>{
      motion.rotation.z=t*speed+i*1.312;
      ring.rotation.z=i*1.23+.077*t;
    });
    const focus=this.focus.children.length>0;
    this.chemical.visible=this.atomic.visible=this.focus.visible=false;
    const main=this.main=focus?this.focus:moleculeMode?this.chemical:this.atomic;
    const cam=this.view.cam,half=Math.atan(Math.tan(cam.fov*Math.PI/360)*Math.min(1,cam.aspect));
    const radius=focus?(this.kind==='orbital'?1.5:1.31):moleculeMode?1.41:this.orbits.length===1?1.19:1.46;
    const fit=.966*cam.position.z*Math.sin(half)/radius;
    this.factor=scale<=.91?scale:.91+(fit-.91)*((scale-.91)/.84);
    main.position.set(0,0,0);main.scale.setScalar(this.factor);
    main.rotation.set(rot.x,rot.y,rot.z,'YXZ');main.visible=true;
    const r=this.view.r;
    this.scene.environment=this.view.sc.environment;
    this.scene.environmentIntensity=.62;
    r.render(this.scene,this.view.cam);
  }
}
