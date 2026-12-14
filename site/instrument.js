const tau=Math.PI*2, rad=tau/360;
const cyan='#6be9ff',ice='#c2faff',blue='#2686ab',amber='#ffa74e';
function pen(ctx){
  function color(a,tint,size){
    ctx.globalAlpha=a;ctx.strokeStyle=tint;ctx.lineWidth=size;
  }
  function path(coords,a=.4,tint=cyan,size=1){
    color(a,tint,size);ctx.beginPath();
    for(let i=0;i<coords.length;i+=2)ctx.lineTo(coords[i],coords[i+1]);
    ctx.stroke();
  }
  function arc(r,start,end,a=.4,tint=cyan,size=1){
    color(a,tint,size);
    ctx.beginPath();ctx.arc(0,0,r,start*rad,end*rad);ctx.stroke();
  }
  function label(txt,x,y,a=.7,tint=cyan,sz=10,align='center'){
    ctx.globalAlpha=a;ctx.fillStyle=tint;ctx.font=sz+'px Plex';ctx.textAlign=align;ctx.fillText(txt,x,y);
  }
  function dot(x,y,r,col=cyan,a=1){
    ctx.globalAlpha=a;ctx.fillStyle=col;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
  }
  function halo(x,y,r,col,a){
    let g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,col);g.addColorStop(1,col+'00');ctx.globalAlpha=a;ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  return {arc,path,dot,label,halo}
}
function prep(id){
  const el=document.getElementById(id),r=Math.min(1.5,devicePixelRatio);
  el.width=Math.round(innerWidth*r);el.height=Math.round(innerHeight*r);
  let ctx=el.getContext('2d');ctx.scale(r,r);return ctx;
}
function polar(r,ang){return [r*Math.cos(ang*rad),r*Math.sin(ang*rad)]}
let rc,cx,cy,dyn;
export function layout(mini){
  let w=innerWidth,h=innerHeight;
  cx=w*.5;cy=h*(mini?.477:.526);
  rc=mini?w*.425:Math.min(h*.368,w*(w<1140?.211:.231));
  let ctx=prep('dial');
  dyn=prep('lens');
  const {arc,path,dot,label,halo}=pen(ctx);
  if(!mini){
    ctx.save();
    // Ground plane, projected in perspective.
    const horizon=h*.679;
    ctx.beginPath();ctx.rect(0,horizon,w,h-horizon);ctx.clip();
    for(let x=-44;x<=44;x++){
      let pos=x*h*.105;
      path([cx+pos*.055,horizon,cx+pos,h*1.04],x%4===0?.136:.058,blue);
    }
    for(let i=1;i<19;i++){
      let y=horizon+h*.38/(i*.43+1);
      path([0,y,w,y],.11,blue);
    }
    ctx.translate(cx,h*.887);ctx.scale(1,.135);
    for(let [sz,opacity,width] of [[1,.38,1],[.91,.29,6],[.86,.41,2],[.74,.21,4],[.61,.33,1.5],[.48,.24,8]])arc(rc*sz,0,360,opacity,cyan,width);
    for(let a=0;a<360;a+=2)arc(rc*.964,a,a+1,a%12?.27:.59,cyan,7);
    ctx.restore();
    ctx.save();
    ctx.translate(cx,h*.888);ctx.scale(1,.105);halo(0,0,rc*1.4,cyan,.21);ctx.restore();
    // Linked top and bottom guide rails.
    for(const side of [-1,1]){
      ctx.save();ctx.translate(cx,0);ctx.scale(side,1);
      let yy=Math.max(58,h*.081);let out=w*.488,inside=Math.min(rc*.72,w*.165);
      path([0,yy,inside-22,yy,inside,yy+16,out,yy+16],.39,blue);
      path([inside+6,yy+20,inside+rc*.23,yy+20,inside+rc*.26,yy+12],.47,cyan);
      path([inside+rc*.32,yy+16,out-28,yy+16,out,yy+40],.37,cyan,1.2);
      for(let i=0;i<7;i++){let x=out-39-i*6;path([x,yy+11,x+5,yy+6],.71-i*.078,amber,2.5)}
      for(let j=0;j<2;j++){
        let y=h*(.148+j*.697),dy=j?-1:1;
        path([out-23,y,out-9,y,out,y+dy*9,out,y+dy*61],.64,blue,1.3);
        path([out,y+dy*12,out,y+dy*28],.79,cyan,2);
        path([out-2,y+dy*76,out-2,y+dy*92],.71,amber,1.5);
      }
      for(let i=0;i<62;i++){
        let y=h*(.312+i*.0064);
        path([out-(i%10===0?10:3),y,out,y],i%10===0?.46:.2,cyan);
      }
      let low=h*.889;
      path([out,low-12,out-12,low,inside+26,low,inside,low+20,0,low+20],.45,blue);
      path([out-25,low,out-94,low],.75,cyan,2);
      for(let i=0;i<8;i++){
        let x=inside+14+i*6;path([x,low+18,x+7,low+12],.6-i*.05,cyan,2.3);
      }
      ctx.restore();
    }
  }
  ctx.save();ctx.translate(cx,cy);
  let r=rc;
  halo(0,0,r*1.15,'#178dbd',.18);
  ctx.globalCompositeOperation='lighter';
  for(let i=-15;i<=15;i++)for(let j=-10;j<=10;j++){
    const x=i*r*.108,y=j*r*.108;
    if(Math.abs(x)>w*.275)continue;
    if(i%4===0&&j%4===0){
      path([x-3,y,x+3,y],.27);path([x,y-3,x,y+3],.27);
    }else dot(x,y,.65,cyan,.24)
  }
  // Long dashed transfer arcs and concentric scales.
  for(let [s,a,line] of [[.34,.16,1],[.51,.12,1],[.695,.14,1],[.726,.11,3],[.8,.19,1],[.861,.29,1],[.936,.33,1],[1,.49,1],[1.04,.26,1]]){
    arc(s*r,0,360,a,blue,line);
  }
  for(let [scale,gap] of [[.553,11],[.819,6],[1.071,4]]){
    ctx.setLineDash([1,gap]);arc(scale*r,0,360,.36,cyan,1.1);ctx.setLineDash([]);
  }
  for(let i=0;i<360;i++){
    const big=i%30===0,med=i%5===0,cl=Math.abs(Math.sin(i*rad));
    path([...polar(.94*r,i),...polar((big?.995:med?.975:.954)*r,i)],big?.89:med?.56:.257,big?ice:cyan,med?1.4:.83);
    if(i%2===0)arc(.709*r,i,i+.65,.27,blue,4.5);
    if(i%3===0 && cl<.65)path([...polar(1.047*r,i),...polar(1.069*r,i+.28)],med?.58:.32,cyan,1.15);
    if(big&&!mini&&cl<.93){
      const xy=polar(1.115*r,i);
      label(String((i+90)%360).padStart(3,'0'),xy[0],xy[1]+4,.77,cyan,Math.max(9,Math.round(r*.031)));
    }
  }
  for(let i of [0,90,180,270]){
    arc(.992*r,i+8,i+27,.39,blue,6);
    arc(.992*r,i+29,i+39,.64,cyan,3);
    arc(.992*r,i+54,i+67,.23,cyan,6);
    arc(.954*r,i-3,i+3,.84,ice,1.8);
    arc(.868*r,i-8,i+8,.4,cyan,2);
    arc(.792*r,i+18,i+53,.26,blue,3);
    arc(.798*r,i+22,i+29,.54,amber,1.4);
    for(let j=0;j<17;j++){
      arc(.894*r,i+25+j*1.49,i+26+j*1.49,.5-j*.018,cyan,j===0?10:5);
    }
    const a=i+42;
    path([...polar(.905*r,a),...polar(.99*r,a),...polar(1.024*r,a+2)],.49,cyan);
    dot(...polar(1.024*r,a+2),2,ice,.76);
  }
  for(let side of [-1,1]){
    ctx.save();ctx.scale(side,1);
    ctx.shadowColor=cyan;ctx.shadowBlur=8;
    arc(r*1.035,-16,16,.9,cyan,1.5);
    arc(r*1.035,-12,-5,.85,cyan,3);
    path([r*.984,-5,r*.955,0,r*.984,5],1,amber,2);
    ctx.shadowBlur=0;
    arc(r*1.047,22,37,.85,amber,2);
    arc(r*1.047,38,41,.82,amber,2);
    arc(r*1.047,-39,-27,.5,cyan,1.5);
    for(let i=0;i<6;i++)arc(r*1.079,19+1.4*i,19.9+1.4*i,.78-i*.086,amber,6);
    let end=w*.26;
    if(!mini && end>r*1.05){
      for(let s of [1,-1]){
        let y=s*h*.245;
        path([end,y,end-22,y,r*.79,y-s*27,r*.73,y-s*27],.37,cyan);
        dot(r*.73,y-s*27,2.1,cyan,.9);
        dot(end,y,1.5,amber,.82);
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
export function animate(t,view,mini,tracked,energy){
  if(!dyn)return;
  let ctx=dyn;ctx.clearRect(0,0,innerWidth,innerHeight);
  let {arc,path,dot,halo}=pen(ctx),r=rc;
  ctx.save();ctx.translate(cx,cy);
  ctx.globalCompositeOperation='lighter';
  let deg=-view.palm.rotation.z/rad,el=tracked?1:.5;
  for(let i=0;i<3;i++){
    let a=t*8+i*120;
    arc(.759*r,a,a+45,.48,cyan,1.3);
    arc(.759*r,a+45,a+61,.48,cyan,3.3);
    dot(...polar(.759*r,a+61),2.5,ice,.9);
    halo(...polar(.759*r,a+61),24,cyan,.43);
    arc(.584*r,-a,-a+22,.48,blue,1.5);
  }
  for(let a of [deg,deg+180]){
    let p=polar(.925*r,a);
    halo(...p,30,amber,.41);
    path([...polar(r*.928,a-1.2),...polar(r*.905,a),...polar(r*.928,a+1.2)],.97,amber,2.4);
    arc(.925*r,a+2,a+13,.7,amber,1.52);
    arc(.925*r,a-14,a-2,.5,amber,1);
  }
  if(!mini){
    for(let [x,y] of [[-1,-.12],[1,.14]]){
      let off=Math.sin(t*.79+x*2.8)*.07;
      let px=x*.99*r,py=(y+off)*r;
      ctx.save();ctx.translate(px,py);ctx.scale(1,.022);halo(0,0,r*.32,cyan,.64);ctx.restore();
      halo(px,py,r*.175,cyan,.29);
    }
    arc(r*.67,268,268+Math.max(.1,energy*190),el,amber,1.5);
  }
  ctx.restore();
}
