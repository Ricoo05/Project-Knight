import assert from 'node:assert/strict';
import {Hands,Duet} from '../site/duet.js';
function hand(x,side,label=side){
  const sign=side==='Left'?1:-1;
  return {id:side,side:label,aspect:1.33,points:Array.from({length:21},(_,i)=>({
    x:x+sign*(i===5?.04:i===17?-.04:0),y:.5-.01*i,z:0
  }))};
}
for(const missing of [0,1,2,3,4]){
  const tracks=new Hands();
  for(let i=0;i<19;i++){
    const t=i*33,x=.26+i*.027;
    const a=hand(x,'Right'),b=hand(1-x,'Left',i===9?'Right':'Left');
    const occluded=i>=8&&i<8+missing;
    const raw=occluded?[b]:i%2?[b,a]:[a,b];
    const observed=tracks.order(raw,t);
    assert.equal(observed.length,raw.length);
    if(occluded){
      assert(tracks.blocked);
      assert.deepEqual(observed.map(h=>h.id),['Left']);
    }else{
      assert.deepEqual(observed.map(h=>h.id),['Right','Left']);
      assert.deepEqual(observed.map(h=>h.side),['Right','Left']);
    }
  }
  assert.equal(tracks.order([hand(.2,'Left')],19*33+215).length,1);
  assert(!tracks.blocked);
  tracks.reset();
  assert.equal(tracks.detect([],900).length,0);
}
const apart=new Hands();
apart.order([hand(.24,'Left'),hand(.74,'Right')],100);
const single=apart.order([hand(.72,'Right')],133);
assert(!apart.blocked);
assert.deepEqual(single.map(h=>h.side),['Right']);
const filter=new Hands(),a=hand(.43,'Right'),b=hand(.58,'Left');
const duplicate=hand(.434,'Right','Left');
for(let i=0;i<30;i++)assert.equal(filter.detect([a,duplicate],33*i).length,1);
assert.equal(filter.detect([b,a],990).length,1);
assert.equal(filter.detect([a],1023).length,1);
assert.equal(filter.detect([a,b],1056).length,1);
assert.equal(filter.detect([b,a],1089).length,2);
assert.equal(filter.detect([a],1122).length,1);
assert.equal(filter.detect(null,1155).length,0);
assert.equal(filter.detect([a],1188).length,1);
console.log('PASS: duplicate labels, phantom second detection, confirmed second hand, loss and reacquisition.');
const events=[],duet=new Duet(op=>events.push(op));
for(let t=0;t<4000;t+=33)duet.update([hand(.3,'Right'),hand(.6,'Left')],t,false,[{open:true},{open:true}]);
assert.deepEqual(events,[]);
console.log('PASS: crossed trajectories, reordered detections, wrong side label, 1–4 missing frames, expiry and no open-palm activation.');
