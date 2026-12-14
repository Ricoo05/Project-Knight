import { Gestures } from '../site/gestures.js';
import {armKit,fingerKit,palmKit} from '../site/metal.js';
import assert from 'node:assert/strict';
const events=[],g=new Gestures((op,payload)=>events.push({op,payload}));
const neutral={ext:[false,false,false,false],left:1,right:1,flex:[0,0,0,0,0]};
const points=Array.from({length:21},()=>({x:.48,y:.5}));
let time=0;
function doPose(pose,frames=1){
  for(let i=0;i<frames;i++){time+=50;g.update({points,side:'Right'},time,{...neutral,...pose})}
}
function check(expected){assert.deepEqual(events.map(x=>x.op).filter((a,i,s)=>a!=='move'||s[i-1]!=='move'),expected);events.length=0}
const point={point:true,ext:[true,false,false,false]},pinch={left:.17};
doPose(point,45);check([]);
doPose(pinch,20);check(['palette']);
doPose({v:true,two:true},29);check([]);
doPose({},1);doPose({v:true,two:true},32);check(['on']);
g.enable(true,time);doPose({},11);doPose(point,8);
assert(events[0].payload.x>0&&events[0].payload.x<1);
check(['move']);
doPose(pinch,2);doPose(point);doPose(point,2);doPose(pinch,2);doPose(point,1);check(['left','left']);
points[8].x+=.04;doPose(point,10);doPose({...point,right:.15},2);doPose(point);check(['move','right']);
points[8].x+=.05;doPose(point,6);doPose(pinch,11);points[8].x+=.03;doPose(pinch,3);doPose(point);check(['move','down','move','release']);
points[8].x-=.06;doPose(point,6);doPose(pinch,11);points[8].x-=.04;doPose(pinch,2);g.clear(time+225);check(['move','down','move','release']);
doPose({two:true},4);points[8].y-=.1;doPose({two:true});check(['scroll']);
doPose({three:true},33);check(['keys']);
doPose({fist:true},17);check(['off']);
g.enable(false,time);g.mini=true;doPose({open:true},36);check(['studio']);
for (let [part,max] of [[armKit(),.18],[palmKit(),1.09],[fingerKit(.35,.13,0),.38]]){
 let geo=part.children[0].geometry;
 geo.computeBoundingBox();assert(geo.boundingBox.max.y<max);
 for(let arr of [geo.attributes.position.array,geo.attributes.normal.array])assert(arr.every(Number.isFinite));
}
console.log('PASS: geometry bounds, standby lock, hold timing, palette, pointer range, double click, right click, drag + release, loss while dragging, scrolling, keyboard, fist and studio.');
// A quick tap, a curved-index pinch and a long stationary pinch each click once.
for(const ms of [16,33,600]){
  g.enable(true,time);time+=200;
  doPose(point,1);events.length=0;
  doPose({...pinch,fist:true,tucked:false},1);
  if(ms===600)doPose(pinch,11);
  time+=ms===600?50:ms;
  g.update({points,side:'Right'},time,{...neutral,open:true});
  check(['left']);
}
g.enable(true,time);time+=200;doPose(point,2);events.length=0;
doPose({...pinch,fist:true,tucked:true},18);check(['off']);
g.enable(false,time);time+=500;doPose({three:true},26);check([]);
g.enable(true,time);time+=200;
points[4].x=points[8].x;
const ok={ext:[false,true,true,true],left:.15};
doPose(ok);points[4].x+=.08;doPose({...ok,left:.9},3);check(['zoom']);
console.log('PASS: fast and held clicks, no fist click, one-hand zoom and no lab shortcut.');
