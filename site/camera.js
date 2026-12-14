// Keep the input queue at one fresh frame, even if the renderer is busy.
export async function openCamera(){
  return navigator.mediaDevices.getUserMedia({audio:false,video:{
    width:{ideal:640},height:{ideal:480},frameRate:{ideal:60,max:60},facingMode:'user'
  }});
}
export function sampleFrames(stream,video,consume){
  let stopped=false,reader,cb;
  const track=stream.getVideoTracks()[0];
  async function fallback(){
    if(stopped)return;
    video.srcObject=stream;
    await video.play();
    function receive(){
      if(stopped)return;
      consume(video,performance.now(),video.videoWidth,video.videoHeight);
      cb=video.requestVideoFrameCallback(receive);
    }
    cb=video.requestVideoFrameCallback(receive);
  }
  async function pump(){
    if(!window.MediaStreamTrackProcessor)return fallback();
    try{
      reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader();
      while(!stopped){
        let {value,done}=await reader.read();
        if(done)break;
        try{if(!stopped)consume(value,performance.now(),value.displayWidth,value.displayHeight)}
        finally{value.close()}
      }
    }catch(e){note('Capture fallback '+e);if(!stopped)await fallback()}
  }
  pump().catch(e=>{if(!stopped)issue('Camera interrupted. Toggle the camera to retry.');note(e)});
  return ()=>{
    stopped=true;
    if(reader)reader.cancel().catch(()=>{});
    if(cb)video.cancelVideoFrameCallback(cb);
  };
}
