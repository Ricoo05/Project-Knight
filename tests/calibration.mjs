import assert from 'node:assert/strict';
import {Calibration,calibratedPose,loadProfiles,saveProfiles,validProfile} from '../site/calibration.js';
import {Gestures} from '../site/gestures.js';
import {Duet,pointerHand} from '../site/duet.js';
const coords=[[0,0],[-.32,.24],[-.57,.5],[-.79,.73],[-.98,.93],[-.36,.93],[-.44,1.4],[-.51,1.74],[-.57,1.98],
  [-.12,1],[-.135,1.51],[-.15,1.87],[-.17,2.14],[.12,.95],[.19,1.43],[.25,1.75],[.3,2.01],[.34,.86],[.5,1.21],[.61,1.45],[.72,1.64]];
function hand(side){
  return {side,aspect:4/3,world:coords.map(([x,y])=>({x:x*.08,y:-y*.08,z:0})),
    points:coords.map(([x,y])=>({x:.5+x*.13,y:.59-y*.17,z:0}))};
}
const a=hand('Right'),b=hand('Left');
const cal=new Calibration();
let t=0,profile;
function sample(h,c,reps=20){
  for(let n=0;n<reps;n++)profile=cal.sample(h,c,t+=50,1.7)||profile;
}
const point={left:1.21,right:.88,point:true,ext:[true,false,false,false]};
const down={...point,left:.37,point:false};
const open={open:true,left:1.28,ext:[true,true,true,true]};
sample(a,open,8);t+=400;sample(a,open,10);
assert.equal(cal.phase,'palm');
sample(a,open);sample(b,point);assert.equal(cal.phase,'point');
sample(a,point);sample(a,down);sample(a,point);sample(a,down);sample(a,point);
assert(validProfile(profile));assert(profile.close>.37&&profile.release>profile.close);
assert.equal(profile.lengths.length,15);
let saved='';
globalThis.localStorage={setItem:(_,s)=>saved=s,getItem:()=>saved};
saveProfiles({Right:profile,Left:{close:10}});
assert.deepEqual(loadProfiles(),{Right:profile});
assert(!saved.includes('points')&&!saved.includes('world'));
const calls=[],send=(name,data)=>calls.push([name,data]);
const motion=new Gestures(send);
const pose=c=>motion.update(a,t+=33,calibratedPose(c,profile));
for(const x of [0,1])for(const y of [0,1]){
  motion.enable(true,t);t+=200;calls.length=0;
  a.points[8].x=.5+(.5-x)*motion.pointer.width*1.01;
  a.points[8].y=motion.pointer.centerY+(y-.5)*motion.pointer.height*1.01;
  pose(point);assert.deepEqual(motion.pointer.position,{x,y});
  a.points[8].y+=.035;
  pose({...point,left:.88});pose(down);pose({...down,left:.52});pose(down);pose(point);
  assert.deepEqual(calls.map(c=>c[0]),['move','left']);
}
calls.length=0;
motion.enable(true,t);t+=200;
a.points[4].x=a.points[8].x+.1;
pose(open);a.points[4].x-=.065;pose(open);t+=80;a.points[4].x+=.06;pose(open);
assert.deepEqual(calls,[['zoom',{dir:-1}],['zoom',{dir:1}]]);
calls.length=0;
const duet=new Duet(send);
a.pose=point;b.pose=open;
assert.equal(pointerHand([b,a],a.side),a);
b.pose=point;assert.equal(pointerHand([a,b],a.side),null);
const pair=()=>duet.update([a,b],t+=100,true,[point,point]);
a.points[8].x=.25;b.points[8].x=.61;
pair();b.points[8].y+=.2;pair();b.points[8].x-=.047;pair();b.points[8].x+=.047;pair();
assert.deepEqual(calls,[['zoom',{dir:-1}],['zoom',{dir:1}]]);
console.log('PASS: isolated hand calibration, loss recovery, persistence, four calibrated corner taps, spare palm and bidirectional zoom.');
