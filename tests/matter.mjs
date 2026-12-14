import assert from 'node:assert/strict';
import {Assembly} from '../site/atoms.js';
import {elements} from '../site/elements.js';
import {constituents,orbital,subshells} from '../site/matter.js';
import {Lab} from '../site/lab.js';
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),body:{classList:{toggle(){}}}};
const messages=[];globalThis.host=event=>messages.push(event);
const model=new Assembly({}),seen=new Set();
for(const element of elements){
  const subs=subshells(element);
  assert.equal(subs.reduce((a,v)=>a+v.count,0),element.z);
  for(const sub of subs){
    assert(sub.count>0&&sub.count<=2*(2*sub.l+1)&&sub.n>sub.l);
    if(seen.has(sub.label))continue;
    seen.add(sub.label);
    const {coords,rgb}=orbital(sub,4096);
    assert(coords.every(Number.isFinite)&&rgb.every(Number.isFinite));
    if(sub.n>1)assert(rgb.some(v=>v===1)&&rgb.some((v,i)=>i%3===0&&v===1));
  }
  model.build(element);
  model.inspect('nucleus');
  const core=model.focus.children[0];
  assert.equal(core.count,element.mass);
  const ids=model.nucleons.map(p=>p.kind+p.index);
  assert.equal(new Set(ids).size,element.mass);
  for(const kind of ['proton','neutron']){
    const count=model.nucleons.filter(p=>p.kind===kind).length;
    assert.equal(count,kind==='proton'?element.z:element.mass-element.z);
    if(!count)continue;
    model.inspect(kind);
    const items=model.focus.children[0].userData.items.map(p=>p.kind);
    assert.deepEqual(items,constituents(kind));
    assert.equal(items.reduce((sum,p)=>sum+(p==='up'?2:-1),0),kind==='proton'?3:0);
    assert.equal(model.picks.length,model.basePicks+16);
  }
}
const lab=Object.create(Lab.prototype);
Object.assign(lab,{detail:true,target:.91});
lab.adjust(.4,3.45);lab.adjust(.67,3.45);assert(lab.full);
lab.adjust(.66,3.45);assert(lab.full);
lab.adjust(.56,3.45);assert(!lab.full);
assert.deepEqual(messages,['fullscreen','restore']);
console.log('PASS: 118 nuclear compositions, particle IDs, valence charges, '+seen.size+' subshells and stable fullscreen thresholds.');
