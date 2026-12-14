// One classic worker per model. The WASM loader uses importScripts.
let detector, role;
self.onmessage=async({data:m})=>{
  try {
    if(m.init){
      role=m.init;
      const {FilesetResolver,HandLandmarker,PoseLandmarker}=await import('./lib/vision_bundle.mjs');
      const wasm=await FilesetResolver.forVisionTasks(new URL('./lib/wasm',location).href);
      const options={baseOptions:{modelAssetPath:new URL('./lib/'+role+'.task',location).href,delegate:'CPU'},runningMode:'VIDEO'};
      if(role==='hand'){
        const create=delegate=>HandLandmarker.createFromOptions(wasm,{...options,baseOptions:{...options.baseOptions,delegate},numHands:2,minHandDetectionConfidence:.5,minHandPresenceConfidence:.48,minTrackingConfidence:.46});
        if(!m.cpu)try{detector=await create('GPU')}catch(e){postMessage({retry:true});return}
        else detector=await create('CPU');
      }else detector=await PoseLandmarker.createFromOptions(wasm,{...options,numPoses:1,minPoseDetectionConfidence:.48,minPosePresenceConfidence:.45,minTrackingConfidence:.45,outputSegmentationMasks:false});
      postMessage({ready:true});return;
    }
    let bmp=m.image,token=m.token;
    try {
      let out=detector.detectForVideo(bmp,m.at),p=out.landmarks[0],result=null;
      if(p){
        if(role==='hand'){
          // The camera frame is not mirrored at inference, so swap selfie labels.
          result=out.landmarks.map((points,i)=>({points,world:out.worldLandmarks[i],side:out.handedness[i][0].categoryName==='Left'?'Right':'Left',aspect:bmp.width/bmp.height}));
        } else {
          result=[13,14].map(i=>({e:p[i],w:p[i+2],conf:Math.min(p[i].visibility,p[i+2].visibility)}));
        }
      }
      if(m.mirror){
        postMessage({at:m.at,result,token,mirror:bmp},[bmp]);bmp=null;
      }else postMessage({at:m.at,result,token});
    } finally {bmp?.close()}
  }catch(err){postMessage({error:String(err)});}
};
