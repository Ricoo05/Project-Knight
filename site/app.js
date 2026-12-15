import {layout,animate} from './instrument.js';
import {Gauntlet} from './scene.js';
import {Gestures,classify} from './gestures.js';
import {Aim} from './aim.js';
import {REACH,DEFAULT_REACH} from './pointer.js';
import {Hands,Duet,pointerHand} from './duet.js';
import {openCamera,sampleFrames} from './camera.js';
const $=id=>document.getElementById(id),all=s=>[...document.querySelectorAll(s)],body=document.body;
const view=new Gauntlet($('holo')),motion=new Gestures((op,payload)=>op==='palette'?choose((chosen+1)%4):host(op,payload));
const video=$('camera'),names=['Thumb','Index','Middle','Ring','Pinky'];
const aim=new Aim(motion.pointer);
const workers={},manual=$('manual'),power=$('power');
const hands=new Hands(),duet=new Duet(host);
let lab=null,otherPoints=null,pair=0,stopSample,drawStart=0,drawn=0,capture=0;
function reach(value){
  motion.reset();motion.pointer.setReach(value);
  localStorage.setItem('reach.v2',motion.pointer.reach);
  all('.reach').forEach(b=>b.textContent=(b.parentElement.classList.contains('tools')?'Reach ':'')+motion.pointer.reach+'×');
}
reach(Number(localStorage.getItem('reach.v2'))||DEFAULT_REACH);
all('.reach').forEach(b=>b.onclick=()=>reach(REACH[(REACH.indexOf(motion.pointer.reach)+1)%REACH.length]));
async function showLab(){
  if(manual.open||lab?.active)return;
  aim.reset();hands.reset();
  host('off');motion.enable(false,performance.now());duet.reset();
  if(mini)host('studio');
  if(!lab){
    const {Lab}=await import('./lab.js');
    lab=new Lab(view,motion);
  }
  lab.open();
}
$('labToggle').onclick=()=>lab?.active?lab.close():showLab();
let running=false,mini=false,live=false,stream,token=0,mode='off',lastSeen=0,prev=0,arm=null,armAt=0,points=null,info={},count=0,fpsAt=0,lastArm=0,chosen=0;
const set=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};
$('flex').innerHTML=names.map(n=>'<div class="finger"><span>'+n+'</span><div><i></i></div><output>—</output></div>').join('');
const bars=all('.finger i'),values=all('.finger output'),meters=all('.meter');
const powerLabel=power.querySelector('span'),compactKey=document.querySelector('#compact button');
const startLabel=$('start').querySelector('strong'),startHint=$('start').querySelector('small');
const updateText=(node,value)=>{if(node.textContent!==value)node.textContent=value};
function choose(i){
  chosen=i;view.look(i);
  all('.palette button').forEach((b,j)=>b.classList.toggle('chosen',i===j));
  body.style.setProperty('--acc',['#7aeeff','#67ebff','#d9aaff','#76ffcc'][i]);
  body.style.setProperty('--atmos',['#802d2626','#008aac27','#a148f237','#21856420'][i]);
  localStorage.setItem('scheme',i);
}
choose(check?(check==='ion'?1:0):Math.min(3,Number(localStorage.getItem('scheme'))||0));
all('.palette button').forEach((b,i)=>b.onclick=()=>choose(i));
all('[data-op]').forEach(b=>b.onclick=()=>host(b.dataset.op));
$('help').onclick=()=>{host('off');manual.showModal()};
$('back').onclick=()=>manual.close();
$('float').onclick=()=>host('mini');
$('flip').onclick=()=>host('flip');
$('titlebar').onpointerdown=e=>{if(e.button===0&&!e.target.closest('button'))host('moveWindow')};
$('titlebar').ondblclick=e=>{if(!mini&&!e.target.closest('button'))host('max')};
power.onclick=()=>{if(running||mode==='loading')stop('off');else start()};
window.chrome?.webview?.addEventListener('message',({data:m})=>{
  if(m==='on'||m==='off'){
    motion.enable(m==='on',performance.now());body.classList.toggle('enabled',motion.armed);
  }
  if(m==='cancel')motion.reset();
  if(m==='blocked')set('smallHint','Windows blocked this action');
  if(m==='mini'||m==='studio'){mini=m==='mini';motion.mini=mini;body.classList.toggle('mini',mini);resize();}
});
function resize(){ view.resize();layout(mini); }
window.addEventListener('resize',resize);resize();
const sk=$('skeleton'),c=sk.getContext('2d');
let previewWidth=0,previewHeight=0;
new ResizeObserver(([entry])=>{
  previewWidth=Math.round(entry.contentRect.width);
  previewHeight=Math.round(entry.contentRect.height);
}).observe(sk);
function preview(t){
  if(mini)return;
  const w=previewWidth,h=previewHeight;
  if(!w||!h)return;
  if(sk.width!==w*2||sk.height!==h*2){sk.width=w*2;sk.height=h*2;c.scale(2,2)}
  c.clearRect(0,0,w,h);
  c.save();c.strokeStyle='#f7b45eaa';c.setLineDash([4,4]);
  const ptr=motion.pointer;
  c.strokeRect(w*(.5-ptr.width/2),h*(ptr.centerY-ptr.height/2),w*ptr.width,h*ptr.height);
  c.restore();
  c.strokeStyle='#8bdeff70';c.lineWidth=1;
  c.beginPath();c.moveTo(w/2-8,h/2);c.lineTo(w/2+8,h/2);c.moveTo(w/2,h/2-8);c.lineTo(w/2,h/2+8);c.stroke();
  if(live&&points){
    for(let hand of [points,otherPoints].filter(Boolean)){
    const pt=hand.map(q=>[(1-q.x)*w,q.y*h]);
    c.strokeStyle=hand===points?'#75ebff':'#ffbd72';c.lineWidth=1.3;
    for(let path of [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[0,17]]){
      c.beginPath();path.forEach(i=>c.lineTo(...pt[i]));c.stroke();
    }
    c.fillStyle='#ebffff';
    pt.forEach(p=>{c.beginPath();c.arc(...p,2,0,2*Math.PI);c.fill()});
    }
  }else{
    const x=w/2,y=h*.47;
    c.save();c.translate(x,y);c.scale(h/153,h/153);c.lineWidth=1.5;
    c.strokeStyle=running?'#82d7f5a3':'#6590a966';
    c.stroke(new Path2D('M-15 43 Q-16 35 -26 26 L-40 5 C-44 -2 -36 -7 -31 -2 L-20 10 L-21 -28 C-21 -37 -10 -37 -10 -28 L-9 -6 L-9 -41 C-9 -50 2 -50 2 -41 L3 -8 L4 -34 C4 -43 15 -43 15 -34 L15 -5 L18 -23 C18 -31 28 -31 28 -22 L28 12 Q28 25 19 34 L18 43 Z'));
    c.restore();
    if(running){
      let y=(.5+.46*Math.sin(t*2.5))*h;
      const g=c.createLinearGradient(0,0,w,0);g.addColorStop(0,'#61ddff00');g.addColorStop(.5,'#61ddffbf');g.addColorStop(1,'#61ddff00');c.fillStyle=g;c.fillRect(0,y,w,1);
    }
  }
}
function status(){
  let a=motion.armed;
  body.classList.toggle('live',live);body.classList.toggle('running',running);
  set('status',live?info.label:mode==='loading'?'Initializing':mode==='error'?'No camera':running?'Show a hand':'Camera off');
  set('hint',live?(otherPoints?'Both hands tracked. Click Periodic table to open the lab.':'Point at a control and pinch to select.'):mode==='loading'?'Starting local vision models.':mode==='error'?'Check camera access and close other camera apps. Then retry.':running?'Show one or both hands to start tracking.':'Turn on the camera to mirror your hands in real time.');
  updateText(powerLabel,mode==='loading'?'Starting':running?'Camera on':mode==='error'?'Retry camera':'Start camera');
  set('mode',live?'LIVE MIRROR':running?'SEARCHING':'PREVIEW');
  set('side',live?otherPoints?'BOTH HANDS':motion.side.toUpperCase()+' HAND':running?'SCANNING':'OFFLINE');
  set('count',live?otherPoints?'42 JOINTS':'21 JOINTS':'0 JOINTS');
  set('arm',live&&view.elbow?'ELBOW + WRIST':'WRIST');
  set('link',a?'Enabled':'Standby');
  set('activity',a?(live?info.label:'Paused'):info.progress?info.label:'Standby');
  set('smallHint',a?otherPoints?'Spread to zoom  ·  Fist to stop':'Fist to stop  ·  Esc for instant stop':running?'V to start  ·  Open palm for studio':'Expand to start camera');
  if(compactKey.disabled===a)compactKey.disabled=!a;
  if(!mini&&!lab?.active)for(let i=0;i<5;i++){
    const val=live&&info.flex?Math.round(info.flex[i]*100):0;
    bars[i].style.transform='scaleX('+val/100+')';
    updateText(values[i],live?String(val):'—');
  }
  updateText(startLabel,motion.hold==='color'?'Next finish':'Hold a V sign');
  updateText(startHint,motion.hold==='color'?'Release after the change':'One hand for 1.5 seconds');
  meters.forEach(el=>el.style.width=(live?info.progress*100:0)+'%');
}
function stop(reason){
  aim.reset();hands.reset();
  stopSample?.();stopSample=null;duet.reset();pair=0;otherPoints=null;lab?.lost();
  token++;running=false;mode=reason;lastSeen=0;live=false;points=null;arm=null;view.liveTo=0;
  motion.enable(false,performance.now());host('cameraOff');
  stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;
  Object.values(workers).forEach(w=>w.terminate());delete workers.hand;delete workers.arm;
  set('rate','— Hz');status();
}
function createWorker(role,id,cpu=false){
  const worker=new Worker('./sensor.js');workers[role]=worker;worker.busy=true;
  const fail=msg=>{
    if(token!==id)return;
    note(role+' '+msg);worker.terminate();delete workers[role];
    if(role==='hand'&&!cpu)createWorker(role,id,true);
    else if(role==='hand')stop('error');
  };
  worker.onerror=e=>fail(e.message);
  worker.onmessage=({data:d})=>{
    if(token!==id)return;
    if(d.error||d.retry){fail(d.error||'using CPU fallback');return;}
    worker.busy=false;
    if(d.ready){worker.ready=true;note('ready '+role);return;}
    report[role]++;
    let t=performance.now();
    if(check==='camera'&&report.hand>12){
      if(role==='arm')measure('arm',t-d.at);
      else {
        measure('sensor',t-d.at);
        if(lastResult)measure('interval',t-lastResult);
        if(lastSample)measure('cadence',d.at-lastSample);
        lastResult=t;lastSample=d.at;
      }
    }
    if(role==='arm'){arm=d.result;armAt=d.at;return;}
    count++;
    if(check&&report.hand>9){
      report.delayTotal=(report.delayTotal??0)+t-d.at;report.avgMs=report.delayTotal/(report.hand-9);
      if(d.result?.length===2){report.dualHits=(report.dualHits||0)+1;report.dualDelay=(report.dualDelay||0)+t-d.at;report.dualMs=report.dualDelay/report.dualHits}
    }
    if(t-fpsAt>=1100){report.tracking=Math.round(count*1000/(t-fpsAt));report.capture=Math.round(capture*1000/(t-fpsAt));set('rate',report.tracking+' Hz');count=0;capture=0;fpsAt=t;}
    const valid=!!d.result?.length&&t-d.at<100;
    const list=valid?hands.order(d.result,d.at):[];
    const blocked=valid&&hands.blocked;
    host('beat',{valid:valid&&!blocked&&!lab?.active});
    if(valid){
      report.hits++;lastSeen=t;
      const [one,two]=list;
      for(const h of list)h.pose=classify(h.world,h.points,h.aspect);
      const primary=pointerHand(list,motion.armed?motion.side:aim.side);
      points=one.points;otherPoints=two?.points;motion.side=motion.side||one.side;
      if(!blocked&&!lab?.active&&!motion.armed&&!mini&&primary){
        const pose=primary.pose;
        if(manual.open&&pose.two){
          manual.scrollTop=Math.max(0,Math.min(1,(one.points[8].y-.29)/.32))*(manual.scrollHeight-manual.clientHeight);
        }
        if(aim.update(primary,pose,t)){
          motion.reset();motion.until=t+300;
        }
      }else aim.reset();
      if(blocked){
        motion.reset();duet.reset();lab?.lost();
        info={label:'Overlapping',progress:0,energy:0};
      }else if(manual.open||lab?.active){
        motion.pointer.halt();
        info={label:'Tracking',progress:0};if(!manual.open)lab.input(list,t,list.map(h=>h.pose));
      }else{
        if(two&&(!primary||!motion.armed)){
          if(!duet.last)motion.reset();
          info=duet.update(list,t,motion.armed,list.map(h=>h.pose));
        }else{
          if(duet.last)motion.reset();
          duet.reset();
          info=motion.update(primary,t,primary.pose);
        }
      }
      if(!manual.open&&!lab?.active){
        const visible=hands.visual(d.at),pose=t-armAt<155?arm:null;
        pair=visible.length===2?1:0;
        view.track(visible[0],pose,d.at);
        if(pair)view.other.track(visible[1],pose,d.at);
        // Submit on receipt instead of holding new landmarks for the next
        // animation callback. The callback fills only the intervening frames.
        renderStudio(performance.now(),pair,info.energy);
        if(check==='camera'&&report.hand>9)recordDraw(d.at);
      }
    }else{
      motion.pointer.halt();
      if(t-lastSeen>130){aim.reset();info=motion.clear(t);pair=0;otherPoints=null;duet.reset();lab?.lost()}
    }
    live=t-lastSeen<175&&lastSeen>0;
    if(!live)points=null;
    if(live||t-labelAt>100||info.label!==lastLabel){status();labelAt=t;lastLabel=info.label}
    if(live&&!mini&&!lab?.active)preview(t*.001);
  };
  worker.postMessage({init:role,cpu});
}
async function start(){
  stop('loading');
  let id=token;
  try{
    const s=await openCamera();
    if(token!==id){s.getTracks().forEach(t=>t.stop());return;}
    stream=s;
    stream.getVideoTracks()[0].onended=()=>{if(id===token)stop('error')};
    if(check){const {width,height,frameRate}=s.getVideoTracks()[0].getSettings();note(JSON.stringify({width,height,frameRate}))}
    running=true;mode='run';count=0;capture=0;fpsAt=performance.now();

    createWorker('hand',id);createWorker('arm',id);host('cameraOn');status();
    stopSample=sampleFrames(s,video,(frame,t,w,h)=>{
      if(id!==token)return;
      capture++;
      feed('hand',t,frame,w,h);
      if(!lab?.active&&!manual.open&&t-lastArm>(live?62:190)){feed('arm',t,frame,w,h);lastArm=t}
    });
  }catch(e){note(e);if(id===token)stop('error');}
}
function feed(role,t,frame,w,h){
  const worker=workers[role],id=token;
  if(!worker?.ready||worker.busy)return;
  worker.busy=true;
  // Transfer a reference to the native camera buffer. Never queue a second
  // inference behind the current one. The worker closes its frame after use.
  if(role==='hand'&&frame.clone&&!worker.bitmap){
    const image=frame.clone();
    try{worker.postMessage({at:t,image,token},[image]);return}
    catch{image.close();worker.bitmap=true}
  }
  const opt=role==='arm'?{resizeWidth:384,resizeHeight:Math.round(384*h/w)}:{};
  createImageBitmap(frame,opt).then(image=>{
    if(id!==token||workers[role]!==worker){image.close();return;}
    worker.postMessage({at:t,image,token},[image]);
  }).catch(e=>{worker.busy=false;note(e);});
}
let draw=0,labelAt=0,lastLabel='',lastStudio=0;
function renderStudio(now,count,energy){
  const dt=Math.min(.09,(now-lastStudio)*.001);
  if(check==='camera'&&report.hand>12)measure('studioInterval',now-lastStudio);
  lastStudio=now;
  view.frame(now*.001,dt,mini,energy,count);
}
const submissionTimes=[];
let lastResult=0,lastSample=0;
const samples={};
function measure(name,value){
  const list=samples[name]??=[];
  list.push(value);
  if(list.length%20)return;
  const sorted=list.slice().sort((a,b)=>a-b);
  (report.timings??={})[name]=[0,.5,.95,1].map(q=>+sorted[Math.round(q*(list.length-1))].toFixed(2));
}
function tick(t){
  if(check==='camera'&&report.hand>12)measure('renderInterval',t-prev);
  if(motion.armed&&!lab?.active)motion.pointer.tick(performance.now());
  const dt=prev?Math.min(.09,(t-prev)*.001):1;prev=t;
  if(!drawStart)drawStart=t;
  if(t-drawStart>1100){report.render=Math.round(drawn*1000/(t-drawStart));set('fps',report.render+' FPS');drawn=0;drawStart=t}
  drawn++;
  if(live&&t-lastSeen>260){aim.reset();live=false;pair=0;otherPoints=null;motion.clear(t);lab?.lost();status()}
  if(lab?.active)lab.frame(t,dt);
  else{
    const now=performance.now();
    // A sample that arrived just after the previous refresh still needs
    // an intermediate pose this refresh. Skip only a near-duplicate draw.
    if(!live||now-lastStudio>=8)renderStudio(now,check==='two'?1:live?pair:(!mini&&now>=view.liveTo?-1:0),live?info.energy:0);
  }
  if(t-draw>47){
    if(!live&&!lab?.active)preview(t*.001);
    if(!lab?.full)animate(t*.001,view,mini,live,live?info.energy:0);
    draw=t;
  }
  requestAnimationFrame(tick);
}
function recordDraw(measureAt){
  // Time the first draw submission for each fresh pose, excluding camera
  // exposure, USB transport, GPU completion and display scanout.
  submissionTimes.push(performance.now()-measureAt);
  if(submissionTimes.length%15)return;
  const sorted=submissionTimes.slice().sort((a,b)=>a-b);
  report.drawSamples=sorted.length;
  report.drawMedianMs=sorted[Math.floor(sorted.length*.5)];
  report.drawP95Ms=sorted[Math.ceil(sorted.length*.95)-1];
}
status();requestAnimationFrame(tick);
if(!check||check==='camera')start();
if(check==='mini'){host('mini')}
if(check==='typing'){host('mini');host('keys')}


if(check==='two')(await import('./lab-check.js')).pairCheck(view);
if(['table','atom','molecule','orbital','nucleus','proton','full','gesture','compactLab'].includes(check)){
  await showLab();
  if(check==='gesture')await (await import('./lab-check.js')).exercise(lab);
  else if(check!=='table')lab.inspect();
  if(check==='molecule')lab.switchModel();
  if(['nucleus','proton','full'].includes(check))lab.inspect('nucleus');
  if(['proton','full'].includes(check))lab.inspect('proton');
  if(check==='full')lab.zoomTo(1.75);
  if(check==='orbital')lab.inspect('orbital');
  if(check==='compactLab')lab.inspect('properties');
}
