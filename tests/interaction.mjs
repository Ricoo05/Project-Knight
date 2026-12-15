import assert from 'node:assert/strict';
import { Pointer,REACH } from '../site/pointer.js';
import { Hands,Duet } from '../site/duet.js';
import { elements } from '../site/elements.js';
import { Assembly,molecule } from '../site/atoms.js';

let commands=[];
const send=(name,args)=>commands.push([name,args]);
const ptr=new Pointer(send);
assert.equal(ptr.reach,3.5);
assert(ptr.width<.2&&ptr.height<.17);
for(let r of REACH){
  ptr.setReach(r);
  for(let x of [0,1])for(let y of [0,1]){
    const raw={x:.5+(.5-x)*ptr.width*1.001,y:ptr.centerY+(y-.5)*ptr.height*1.001};
    const mapped=ptr.map(raw);
    ptr.push(mapped.x,mapped.y,commands.length*33);
    assert.deepEqual(ptr.position,{x,y});
  }
}
ptr.reset();
ptr.push(.25,.35,0);ptr.push(.75,.35,33);
const first=ptr.position.x;
ptr.tick(50);const second=ptr.position.x;
assert.equal(first,.75);
assert.equal(second,first);
ptr.tick(64);
assert(ptr.position.x>.74);
ptr.push(.8,.35,66);ptr.tick(83);
assert(ptr.position.x>.8&&ptr.position.x<=.815);
ptr.halt();let stop=commands.length;
ptr.tick(85);assert.equal(commands.length,stop);
const hand=(x,side)=>({side,aspect:1.33,points:Array.from({length:21},()=>({x,y:.4}))});
const a=hand(.3,'Right'),b=hand(.6,'Left'),h=new Hands();
assert.equal(h.order([a,b],10)[0],a);assert.equal(h.order([b,a],60)[0],a);
const pair=new Duet(send),pose=(p,t,armed=true)=>pair.update([a,b],t,armed,[p,p]);
commands=[];pose({left:.16},101);
a.points[8].x=.18;pose({left:.16},218);
a.points[8].x=.32;pose({left:.16},331);
assert.deepEqual(commands,[['zoom',{dir:1}],['zoom',{dir:-1}]]);
commands=[];pair.reset();
for(let t=0;t<=1500;t+=50)pose({open:true,left:.8},t,false);
assert.deepEqual(commands,[]);
commands=[];for(let t=1600;t<=2400;t+=50)pose({fist:true},t,true);
assert.equal(commands[0][0],'off');
assert.equal(elements.length,118);
assert.equal(new Set(elements.map(e=>e.x+','+e.y)).size,118);
assert.deepEqual(elements[25].shells,[2,8,14,2]);
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const assembly=new Assembly({});
let examples=0;
for(const [i,e] of elements.entries()){
  assert.equal(e.z,i+1);assert(e.mass>=e.z);
  assert.equal(e.shells.reduce((a,v)=>a+v,0),e.z);
  assembly.build(e);
  assert.equal(assembly.core.children[0].count,e.mass);
  assert.equal(assembly.orbits.length,e.shells.length);
  let n=0;assembly.atomic.traverse(o=>{if(o.isInstancedMesh&&o.material===assembly.electronMaterial)n+=o.count});
  assert.equal(n,e.z);
  const m=molecule(e.symbol);
  if(m){
    examples++;
    for(let [s,x,y,z] of m.atoms)assert(s&&Number.isFinite(x+y+z));
    for(let [u,v] of m.bonds)assert(m.atoms[u]&&m.atoms[v]);
  }
}
console.log('PASS: all eight reach settings, 60 Hz in-between update, no motion after stop, wrist continuity, zoom, lab, fist, 118 atom meshes and '+examples+' element / molecule pairings.');
