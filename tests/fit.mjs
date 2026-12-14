import assert from 'node:assert/strict';
import * as T from '../site/lib/three.module.min.js';
import {fitLandmark,sharedFrame,projectHand} from '../site/fitting.js';
for(const aspect of [4/3,16/9,1])for(const screen of [16/9,1,3/4]){
  const cam=new T.PerspectiveCamera(30,screen,.1,50);
  cam.position.z=7.3;cam.updateMatrixWorld();
  for(let i=0;i<21;i++){
    const p={x:i/20,y:(i*3%21)/20,z:-i/100};
    const xyz=new T.Vector3(...fitLandmark(p,aspect,cam)).project(cam);
    assert(Math.abs(xyz.x-(1-2*p.x)*Math.min(1,aspect/screen))<1e-6);
    assert(Math.abs(xyz.y-(1-2*p.y)*Math.min(1,screen/aspect))<1e-6);
  }
}
console.log('PASS: mirrored glove projection for 21 landmarks across nine camera/window combinations.');
for(const mirror of [false,true])for(const mini of [false,true]){
  const cam=new T.PerspectiveCamera(30,1.65,.1,50);
  cam.position.z=7.3;cam.updateMatrixWorld();
  for(const offset of [-.17,0,.17]){
    const hands=[-1,1].map(sign=>({aspect:4/3,points:Array.from({length:21},(_,i)=>({
      x:.5+sign*(i===8?offset:.14),y:i===8?.32:.55+i*.008,z:sign*.025
    }))}));
    const frame=sharedFrame(hands,cam.aspect,mini,mirror);
    const [a,b]=hands.map((h,i)=>new T.Vector3(...projectHand(h,cam,frame[i])[8]).project(cam));
    if(offset===0)assert(Math.abs(a.x-b.x)+Math.abs(a.y-b.y)<1e-7);
    else assert.equal(Math.sign(a.x-b.x),Math.sign(offset));
  }
}
console.log('PASS: touching and crossing fingertips in studio, mirror and compact layouts.');
