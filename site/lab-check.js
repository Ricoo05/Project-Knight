import {Hands} from './duet.js';
import {sharedFrame} from './fitting.js';
// WebView test. Only the camera pose stream is simulated. No native input events.
export function fitCheck(fit,view){
  const coords=[[0,-.5],[-.31,-.24],[-.57,-.09],[-.84,.02],[-1.07,.12],
    [-.36,.43],[-.44,.91],[-.51,1.24],[-.57,1.48],
    [-.12,.5],[-.135,1.01],[-.15,1.37],[-.17,1.64],
    [.12,.45],[.19,.93],[.25,1.25],[.3,1.51],
    [.34,.36],[.5,.71],[.61,.95],[.72,1.14]];
  const aspect=4/3;
  const points=coords.map(([x,y])=>({x:.5-x*.17/aspect,y:.5-y*.17,z:0}));
  const world=coords.map(([x,y])=>({x:-x*.08,y:-y*.08,z:0}));
  const hand={points,world,aspect,side:'Right'};
  fit.toggle(true);
  const point=structuredClone(hand);
  for(let j of [9,13,17]){
    for(const space of ['world','points']){
      point[space][j+3]={...point[space][j]};
      point[space][j+2]={...point[space][j+1],z:.05};
    }
  }
  const pinch=structuredClone(point);
  for(const space of ['world','points'])pinch[space][4]={...pinch[space][8]};
  let t=0;
  for(const pose of [hand,point,pinch,point,pinch,point]){
    fit.prepare(pose);
    for(let i=0;i<22;i++)fit.sample(pose,t+=45);
  }
  if(!fit.locked)throw Error('Glove alignment failure '+fit.cals.Right.phase);
  fit.prepare(hand);fit.sample(hand,t+50);
  view.track(hand,null,performance.now()+8500);
  view.frame(performance.now()*.001,.03,false,0);
  view.sc.updateMatrixWorld(true);
  for(let finger=0;finger<5;finger++){
    const tip=view.bones[finger][2],index=4*(finger+1);
    const end=tip.localToWorld(tip.position.clone().set(0,[.302,.249,.267,.252,.211][finger],0)).project(view.cam);
    const target=hand.points[index],s=Math.min(1,view.cam.aspect/aspect);
    if(Math.abs(end.x-(1-2*target.x)*s*aspect/view.cam.aspect)>1e-5||
       Math.abs(end.y-(1-2*target.y)*s)>1e-5)throw Error('Glove endpoint mismatch '+index);
  }
  note('PASS all five rendered fingertip endpoints');
  window.report.fitting='PASS';
  if(window.check==='two'){
    fit.toggle(true,true);
    const pair=(h,x)=>{
      const a=structuredClone(h),b=structuredClone(h);b.side='Left';
      for(let i=0;i<21;i++){
        a.points[i].x-=x;b.points[i].x=1-a.points[i].x;
        b.world[i].x*=-1.09;
      }
      return [a,b];
    };
    for(const pose of [hand,point,pinch,point,pinch,point]){
      const list=pair(pose,.185);list.forEach(h=>fit.prepare(h));
      for(let i=0;i<23;i++)fit.sample(list,t+=45);
    }
    if(!fit.locked||fit.profiles.Left?.width===fit.profiles.Right?.width)throw Error('Dual calibration failed');
    window.report.dual='PASS';
    const tracks=new Hands();
    const start=performance.now();
    let last=0;
    const move=now=>{
      if(now-last>28){
        last=now;
        const x=.18*Math.cos((now-start)*.0025);
        const both=pair(hand,x);
        const list=tracks.order(x<0?both.reverse():both,now);
        list.forEach(h=>fit.prepare(h));fit.sample(list,now);
        const frames=sharedFrame(list,view.cam.aspect,false,true);
        view.track(list[0],null,now,frames[0]);view.other.track(list[1],null,now,frames[1]);
        window.report.pairFrames=(window.report.pairFrames||0)+1;
      }
      requestAnimationFrame(move);
    };
    requestAnimationFrame(move);
  }
}

export async function exercise(lab){
  const check=(ok,what)=>{if(!ok)throw Error('Gesture failure — '+what);note('PASS '+what)};
  const ptr=lab.motion.pointer;
  const h={aspect:4/3,side:'Right',points:Array.from({length:21},()=>({x:.5,y:.5,z:0}))};
  const b={...h,side:'Left',points:h.points.map(v=>({...v}))};
  const point={ext:[true,false,false,false],point:true,left:.91};
  const pinch={ext:[false,false,false,false],left:.16};
  let t=performance.now()+1000;
  function aim(x,y){
    Object.assign(h.points[8],{x:.5+(.5-x/innerWidth)*ptr.width,y:ptr.centerY+(y/innerHeight-.5)*ptr.height});
    lab.input([h],t+=400,[point]);
  }
  function tap(){
    h.points[8].y+=.045;
    lab.input([h],t+=33,[pinch]);lab.input([h],t+=45,[point]);
  }
  function select(node){
    const r=node.getBoundingClientRect();
    aim(r.x+r.width/2,r.y+r.height/2);
    if(lab.aim.hover!==node)throw Error('Missed '+node.textContent);
    tap();
  }
  await new Promise(r=>requestAnimationFrame(r));
  for(const cell of lab.cells){
    const box=cell.getBoundingClientRect();aim(box.x+box.width/2,box.y+box.height/2);
    if(lab.aim.hover!==cell)throw Error('Tile mismatch '+cell.dataset.z);
  }
  check(true,'All 118 projected targets');
  select(lab.cells[25]);
  check(lab.chosen.symbol==='Fe'&&lab.kind==='atom','Pinch iron with fingertip drift');
  select(document.querySelector('#analysis .nucleus'));
  check(lab.kind==='nucleus','Select nucleus with pinch');
  for(let i=0;i<7;i++)lab.frame(performance.now(),.08);
  aim(innerWidth/2,innerHeight/2);tap();
  check(['neutron','proton'].includes(lab.kind),'Raycast a single nucleon in 3D');
  select(document.querySelector('#analysis .up'));
  check(lab.kind==='up','Pinch to quark');
  select(document.querySelector('#facts button'));
  check(['neutron','proton'].includes(lab.kind),'Navigate back');
  h.points[8].x=.35;b.points[8].x=.57;
  const pair=()=>lab.input([h,b],t+=40,[point,point]);
  const z=lab.target,rot={...lab.rot};
  pair();b.points[8].y-=.21;pair();
  check(lab.target===z&&lab.rot.x===rot.x&&lab.rot.z===rot.z,'No vertical zoom or tilt');
  b.points[8].x+=.21;pair();
  check(lab.full,'Full horizontal zoom');
  b.points[8].x-=.105;pair();
  check(!lab.full&&lab.target<1.6,'Two-hand zoom out');
  b.points[8].x+=.105;pair();
  lab.input([h],t+=33,[point]);
  check(lab.full,'One-hand transition stays at full zoom');
  lab.back();
  h.points[4].x=h.points[8].x;
  const ok={ext:[false,true,true,true],left:.16};
  lab.input([h],t+=400,[ok]);h.points[4].x+=.07;
  lab.input([h],t+=33,[{...ok,left:.8}]);
  check(lab.full,'Single-hand zoom');
  h.points[4].x-=.06;lab.input([h],t+=33,[ok]);
  check(!lab.full&&lab.target<1.5,'Single-hand zoom out');
  lab.back();lab.table();
  const r=lab.cells[7].getBoundingClientRect();aim(r.x+r.width/2,r.y+r.height/2);
  for(let i=0;i<12;i++)lab.input([h],t+=100,[point]);
  check(lab.detail&&lab.chosen.symbol==='O','Dwell oxygen');
  select(document.querySelector('.orbital'));
  check(lab.kind==='orbital','Select orbital');
  window.report.gestures='PASS';
}
