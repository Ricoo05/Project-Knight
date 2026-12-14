import {elements} from './elements.js';
import * as T from './lib/three.module.min.js';

export const particles={
  proton:['Proton','p⁺','Baryon','+1 e','½','938.272 MeV','Two up quarks and one down give a net charge of +1 e. Gluons and transient quark pairs also contribute to the internal dynamics.'],
  neutron:['Neutron','n⁰','Baryon','0','½','939.565 MeV','One up and two down quarks give zero net charge. A free neutron can decay into a proton, an electron and an electron antineutrino.'],
  electron:['Electron','e⁻','Lepton','−1 e','½','0.511 MeV','A bound electron occupies a quantum state. A spatial orbital can hold two electrons with opposite spin projections. No smaller constituents are known.'],
  up:['Up quark','u','Quark','+⅔ e','½',null,'An elementary matter particle. Its electric charge is positive. The strong interaction confines quarks inside color-neutral particles.'],
  down:['Down quark','d','Quark','−⅓ e','½',null,'An elementary matter particle. In neutron beta decay a down quark changes into an up quark through the weak interaction.'],
  gluon:['Gluon','g','Gauge boson','0','1','0','Gluons carry color charge and mediate the strong interaction. They can interact with each other. The luminous filaments are a visual analogy.']
};
export function subshells(el){
  const prefix=el.config.match(/^\[(\w+)\]/)?.[1];
  const list=prefix?subshells(elements.find(e=>e.symbol===prefix)):[];
  for(const [,n,l,count] of el.config.matchAll(/(\d)([spdf])(\d+)/g))
    list.push({n:+n,l:'spdf'.indexOf(l),label:n+l,count:+count});
  return list;
}
export function constituents(type){
  return type==='proton'?['up','up','down']:['up','down','down'];
}
function rng(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
function laguerre(k,a,x){
  let p=1,q=1+a-x;
  for(let j=2;j<=k;j++)[p,q]=[q,((2*j-1+a-x)*q-(j-1+a)*p)/j];
  return k?q:1;
}
function angular(l,c){
  return [1,c,(3*c*c-1)/2,c*(5*c*c-3)/2][l];
}
// Sample |R_nl|² r² dr and |Y_l0|² d(cos θ) dφ independently.
// rho is 2Zr/(n a0). The display rescales the hydrogenic reference orbital.
export function orbital({n,l},size=48000){
  const random=rng(132+n*7+l),steps=2048,max=6*n+9;
  const cdf=new Float64Array(steps);
  for(let i=1;i<steps;i++){
    const rho=i*max/steps;
    cdf[i]=cdf[i-1]+Math.exp(-rho)*rho**(2*l+2)*laguerre(n-l-1,2*l+1,rho)**2;
  }
  const coords=new Float32Array(3*size),rgb=new Float32Array(3*size);
  for(let i=0;i<size;i++){
    const q=random()*cdf[steps-1];
    let lo=0,hi=steps-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(cdf[mid]<q)lo=mid;else hi=mid;
    }
    const rho=(hi-random())*max/steps;
    let y;do{y=2*random()-1}while(random()>angular(l,y)**2);
    const radius=1.38*rho/(4*n+3),a=2*Math.PI*random(),xz=radius*Math.sqrt(1-y*y);
    coords.set([xz*Math.cos(a),radius*y,xz*Math.sin(a)],3*i);
    rgb.set(angular(l,y)*laguerre(n-l-1,2*l+1,rho)>0?[.13,.81,1]:[1,.35,.095],3*i);
  }
  return {coords,rgb};
}
function dust(group,coords,rgb,size,opacity){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(coords,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  const mat=new T.PointsMaterial({vertexColors:true,transparent:true,opacity,blending:T.AdditiveBlending,depthWrite:false,size});
  const field=new T.Points(g,mat);group.add(field);return field;
}
export function electronCloud(group,sub){
  const {coords,rgb}=orbital(sub);
  dust(group,coords,rgb,.026,.46);
}
export function interior(model,group,type){
  const composite=['proton','neutron'].includes(type),random=rng(71);
  const types=composite?constituents(type):[type];
  const centers=types.map((_,i)=>{
    const a=2*Math.PI*i/3+.44;
    return composite?new T.Vector3(.72*Math.cos(a),.72*Math.sin(a),i===1?-.29:.24):new T.Vector3();
  });
  const colors={up:0xff713b,down:0x299cff,gluon:0x58ffc6,electron:0x3cd7ff};
  const balls=model.balls(group,centers,types.map(s=>colors[s]),types.map(()=>composite?.218:.36));
  if(composite)model.register(balls,types.map((kind,index)=>({kind,index})));
  for(const [i,c] of centers.entries()){
    const light=model.light(group,colors[types[i]],composite?1.32:2.75,.87);light.position.copy(c);
  }
  const coords=[],rgb=[];
  for(let i=0;i<16000;i++){
    const phi=random()*Math.PI*2,v=2*random()-1,xy=Math.sqrt(1-v*v);
    const radius=(i%3===0?1.26+.045*random():1.24*Math.cbrt(random()));
    coords.push(radius*xy*Math.sin(phi),radius*v,radius*xy*Math.cos(phi));
    rgb.push(...(i%11===0?[1,.46,.14]:[.125,.65,.97]));
  }
  dust(group,coords,rgb,.016,.37);
  const lines=new T.Group();group.add(lines);
  for(let i=0;i<(composite?15:9);i++){
    const pts=[];
    for(let j=0;j<=125;j++){
      const u=j/125,a=u*Math.PI*2;
      if(composite){
        const c=centers[i%3].clone().lerp(centers[(i+1)%3],u);
        const r=Math.sin(Math.PI*u)*(.09+.047*(i%5)),k=a*(5+i%5)+i;
        c.add(new T.Vector3(Math.cos(k)*r,Math.sin(k)*r,Math.cos(2*k)*r+.32*Math.sin(a+i)*Math.sin(a/2)));
        pts.push(c);
      }else{
        const r=.72+.19*Math.sin(a*5+i);
        pts.push(new T.Vector3(r*Math.cos(a),r*Math.sin(a),.14*Math.cos(a*6)).applyEuler(new T.Euler(i*.72,i*.35,i)));
      }
    }
    const geo=new T.BufferGeometry().setFromPoints(pts);
    const line=new T.Line(geo,new T.LineBasicMaterial({color:i%3?0x4df7dd:0xffaa65,transparent:true,opacity:.57,blending:T.AdditiveBlending,depthWrite:false}));
    lines.add(line);
    if(composite)model.register(line,[{kind:'gluon'}]);
  }
}
