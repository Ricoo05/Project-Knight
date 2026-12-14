window.host=(op,extra={})=>window.chrome?.webview?.postMessage({op,...extra});
window.check=new URLSearchParams(location.search).get('check');
window.report={hand:0,arm:0,hits:0};
window.note=(text)=>{if(check)host('log',{text:String(text)})};
function issue(text){let el=document.getElementById('issue');el.hidden=false;el.textContent=text;note(text)}
window.addEventListener('error',e=>issue(e.message));
window.addEventListener('unhandledrejection',e=>issue(String(e.reason)));
if(check){const original=console.error;console.error=(...args)=>{note(args.join(' ').slice(0,1200));original(...args)}}
