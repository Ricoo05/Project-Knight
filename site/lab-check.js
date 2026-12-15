import {Hands} from './duet.js';
// WebView test. Only the camera pose stream is simulated. No native input events.
export function pairCheck(view,setCount){
  const coords=[[0,-.5],[-.31,-.24],[-.57,-.09],[-.84,.02],[-1.07,.12],
    [-.36,.43],[-.44,.91],[-.51,1.24],[-.57,1.48],
    [-.12,.5],[-.135,1.01],[-.15,1.37],[-.17,1.64],
    [.12,.45],[.19,.93],[.25,1.25],[.3,1.51],
    [.34,.36],[.5,.71],[.61,.95],[.72,1.14]];
  const aspect=4/3;
  const points=coords.map(([x,y])=>({x:.5-x*.17/aspect,y:.5-y*.17,z:0}));
  const world=coords.map(([x,y])=>({x:-x*.08,y:-y*.08,z:0}));
  const hand={points,world,aspect,side:'Right'};
  const tracks=new Hands();
  const start=performance.now();
  let last=0,step=0,expected=0;
  function move(now){
    if(step){
      const shown=Number(view.root.visible)+Number(view.other.root.visible);
      if(shown!==expected)throw Error('Studio expected '+expected+' hands but displayed '+shown);
      if(step===12)window.report.visibility='PASS';
    }
    if(now-last>28){
      last=now;
      const x=.18*Math.cos((now-start)*.0025);
      const a=structuredClone(hand),b=structuredClone(hand);b.side='Left';
      for(let i=0;i<21;i++){
        a.points[i].x-=x;b.points[i].x=1-a.points[i].x;
        b.world[i].x*=-1;
      }
      const both=x<0?[b,a]:[a,b];
      const raw=[[],[a],[a,{...a,side:'Left'}],both,[a],both,both,[a],[],[a]][step]??both;
      const list=tracks.detect(raw,now);
      expected=[0,1,1,1,1,1,2,1,0,1,1,2][step]??2;
      step++;
      setCount(list.length);
      if(list[0])view.track(list[0],null,now);
      if(list[1])view.other.track(list[1],null,now);
      window.report.pairFrames=(window.report.pairFrames||0)+1;
    }
    requestAnimationFrame(move);
  }
  requestAnimationFrame(move);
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
