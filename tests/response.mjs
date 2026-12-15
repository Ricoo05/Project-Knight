// Model-only response to 30 Hz hand samples, rendered at 60 Hz. No camera or OS input.
import assert from 'node:assert/strict';
import * as T from '../site/lib/three.module.min.js';
import {Gauntlet} from '../site/scene.js';
globalThis.innerWidth=1600;
function rig(){
  const g=Object.create(Gauntlet.prototype),group=()=>new T.Group();
  Object.assign(g,{cam:{aspect:16/9},root:group(),arm:group(),palm:group(),rot:group(),
    bones:Array.from({length:5},()=>[group(),group(),group()]),raw:[],u:[],liveTo:0,side:1,tgt:new T.Vector3(),zoom:1});
  return g;
}
const base=[[0,0,0],[-.3,.22,0],[-.54,.51,0],[-.76,.74,0],[-.98,.9,0],
  [-.36,.91,0],[-.36,1.38,0],[-.36,1.7,0],[-.36,1.95,0],
  [-.12,1,0],[-.12,1.5,0],[-.12,1.86,0],[-.12,2.13,0],
  [.13,.96,0],[.13,1.44,0],[.13,1.77,0],[.13,2.02,0],
  [.34,.85,0],[.38,1.22,0],[.41,1.46,0],[.44,1.67,0]];
function sample(x,bend){
  const coords=base.map(v=>v.slice());
  for(let i=7;i<=8;i++){
    const len=coords[i][1]-coords[6][1];
    coords[i][1]=coords[6][1]+len*Math.cos(bend);coords[i][2]=len*Math.sin(bend);
  }
  return {side:'Right',aspect:4/3,points:coords.map(([u,v,w])=>({x:.5-x-u*.11,y:.62-v*.15,z:-w*.11})),
    world:coords.map(([u,v,w])=>({x:-u*.08,y:-v*.08,z:-w*.08}))};
}
function step(pair){
  const g=rig(),xs=[],angles=[];
  for(let n=-60;n<60;n++){
    const t=(n+61)*1000/60;
    if(n%2===0)g.track(sample(n>=0?.065:0,n>=0?1.15:0),null,t);
    g.frame(t/1000,1/60,false,0,pair);
    const finger=new T.Vector3(0,1,0).applyQuaternion(g.bones[1][1].quaternion);
    if(n>=-1){xs.push(g.root.position.x);angles.push(Math.atan2(finger.z,finger.y))}
  }
  function frames(series){
    const start=series[0],end=series.at(-1);
    assert(Math.abs(end-start)>.1);
    const response=series.map(x=>(x-start)/(end-start));
    assert(Math.max(...response)<1.04);
    return response.findIndex(x=>x>=.9);
  }
  return {wristFrames:frames(xs),fingerFrames:frames(angles)};
}
for(const pair of [0,1]){
  const result=step(pair);
  console.log(pair?'Two hands':'One hand',result);
  assert.deepEqual(result,{wristFrames:1,fingerFrames:1});
}
// A reversal, a pause and a lost track must all cancel the motion estimate.
const g=rig();
function update(at,x,estimated=false){
  const input=sample(x,x*5);
  if(estimated)Object.assign(input,{estimated,expires:at+60});
  g.track(input,null,at);
  g.frame(at/1000,1/60,false,0,1);
  assert(g.root.position.toArray().every(Number.isFinite));
}
update(100,0);update(133,.025);update(166,.05);
assert(g.coast.x>0);
update(199,.025);
assert.equal(g.coast.length(),0);
update(232,.025);
assert.equal(g.coast.length(),0);
update(265,.04);update(298,.055,true);
assert.equal(g.coast.length(),0);
assert(g.lead.every(v=>v.length()===0));
update(520,.09);
assert.equal(g.coast.length(),0);
console.log('PASS: bounded movement between samples, reversal, pause and reacquisition.');

// Verify visibility on every refresh, including before the first detection
// and after a detector stall. Only camera-off mode may show the preview.
const studio=rig();
studio.other=rig();
let clears=0,draws=0;
studio.r={clear(){clears++}};
studio.frame=(time,dt,mini,energy,pair)=>{
  draws++;
  assert.equal(!!pair,studio.other.root.visible);
};
function display(now,count,expected){
  studio.studio(now,1/60,false,0,count);
  assert.equal(Number(studio.root.visible)+Number(studio.other.root.visible),expected);
}
display(15,0,0);
display(30,0,0);
assert.equal(clears,1);
assert.equal(draws,0);
studio.track(sample(.08,0),null,40);
display(50,1,1);
studio.other.track(sample(-.08,0),null,60);
display(70,2,2);
display(85,1,1);
display(95,0,0);
display(290,2,0);
display(310,null,1);
assert.equal(draws,4);
console.log('PASS: no demo while searching, one / two / one / zero visible rigs, expired poses and single offline preview.');

// A step response misses judder on sustained movement. Simulate 30 Hz input,
// 20 ms for tracking and scheduling, and a 60 Hz display one refresh later.
for(const pair of [0,1]){
  const hand=rig(),dt=1000/60,speed=.00055;
  const gain=pair?hand.cam.aspect*.64*4.8:hand.cam.aspect*1.7;
  const errors=[],travel=[];
  const neutral=sample(0,0).points;
  const offset=.5-(neutral[0].x+neutral[9].x)*.5;
  let previous;
  for(let frame=0;frame<24;frame++){
    const at=500+frame*dt,x=(frame-12)*dt*speed;
    if(frame%2===0)hand.track(sample(x,0),null,at);
    hand.frame((at+20)/1000,1/60,false,0,pair);
    const center=new T.Vector3(0,.49,0).applyQuaternion(hand.palm.quaternion)
      .multiplyScalar(hand.root.scale.x).add(hand.root.position).x/gain-offset;
    if(frame>=6){
      errors.push(Math.abs((x-center)/speed+20+dt));
      travel.push((center-previous)/speed/dt);
    }
    previous=center;
  }
  const mean=errors.reduce((a,b)=>a+b)/errors.length;
  console.log(pair?'Pair':'Solo','modeled tracking error (ms)',mean.toFixed(2),
    'shortest / longest step',Math.min(...travel).toFixed(2),Math.max(...travel).toFixed(2));
  assert(mean<5&&travel.every(d=>d>.80&&d<1.20),'Uneven motion or excess delay during a continuous sweep');
}
