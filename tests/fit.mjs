import assert from 'node:assert/strict';
import * as T from '../site/lib/three.module.min.js';
import {fitLandmark} from '../site/fitting.js';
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
