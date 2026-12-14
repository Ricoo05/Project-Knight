import * as T from './lib/three.module.min.js';
import {mergeGeometries} from './lib/BufferGeometryUtils.js';

// In local space Y follows a bone, +Z points out of the palm.
const V=T.Vector3, M=T.Matrix4, pi=Math.PI;
import {edge,through,shell} from './finish.js';
export {palette,schemes,uni} from './finish.js';
// Produce hard-surface pieces from transverse profiles, with distinct bevel faces.
const cut=[[.61,1],[-.61,1],[-.9,.74],[-1,.36],[-1,-.45],[-.77,-.86],[-.51,-1],[.51,-1],[.77,-.86],[1,-.45],[1,.36],[.90,.74]];

function oval(square=2.65){
 return Array.from({length:36},(_,i)=>{
   let q=i*Math.PI/18;
   const exp=x=>Math.sign(x)*Math.pow(Math.abs(x),2/square);
   return [exp(Math.cos(q)),exp(Math.sin(q))];
 });
}
const smooth=oval(),broad=oval(3.8);
const oct=[[.72,1],[-.72,1],[-1,.65],[-1,-.65],[-.72,-1],[.72,-1],[1,-.65],[1,.65]];
function loft(rows,shape=cut) {
  const pts=[], k=shape.length;
  for(let [y,w,d,x=0,z=0,tilt=0,slant=0] of rows)for(let [u,v] of shape)pts.push(x+u*w,y+Math.abs(u)*tilt+v*slant,z+d*v);
  let idx=[];
  for(let j=0;j<rows.length-1;j++)for(let i=0;i<k;i++){
    const a=j*k+i,b=j*k+(i+1)%k;
    idx.push(a,a+k,b, b,a+k,b+k);
  }
  let end=(rows.length-1)*k;
  for(let i=1;i<k-1;i++)idx.push(0,i,i+1,end,end+i+1,end+i);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setIndex(idx);if(k>20)geo.computeVertexNormals();
  return geo;
}
function panel(points,z,depth,bevel) {
  const path=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
  return new T.ExtrudeGeometry(path,{depth,bevelEnabled:true,bevelSize:bevel,bevelThickness:bevel,bevelSegments:3,curveSegments:8}).translate(0,0,z);
}
class Kit {
  parts=[];
  add(geo,mat,x=0,y=0,z=0,rx=0,ry=0,rz=0) {
    geo.applyMatrix4(new M().makeRotationFromEuler(new T.Euler(rx,ry,rz)).setPosition(x,y,z));
    // Keep the shared vertices of smooth parts. Only flat plates need split normals.
    if(geo.index&&!geo.attributes.normal)geo=geo.toNonIndexed();
    geo.deleteAttribute('uv');if(!geo.attributes.normal)geo.computeVertexNormals();
    if(!geo.index){
      const count=geo.attributes.position.count;
      const idx=count>65535?new Uint32Array(count):new Uint16Array(count);
      for(let i=0;i<count;i++)idx[i]=i;
      geo.setIndex(new T.BufferAttribute(idx,1));
    }
    geo.setAttribute('alloy',new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(mat),1));
    this.parts.push(geo);
  }
  ring(y,w,d,h,mat,b=.006,x=0,z=0,tilt=0) {
    b=Math.min(b,h*.31);
    this.add(loft([[y-h/2,w-b,d-b,x,z,tilt],[y-h/2+b,w,d,x,z,tilt],[y+h/2-b,w,d,x,z,tilt],[y+h/2,w-b,d-b,x,z,tilt]],smooth),mat);
  }
  strut(a,b,r,m,n=8){
    const d=new V(...b).sub(new V(...a));
    let g=new T.CylinderGeometry(r,r,d.length(),n);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0,1,0),d.normalize()));
    this.add(g,m,...a.map((x,i)=>(x+b[i])*.5));
  }
  disc(x,y,z,r,d,m,n=24,axis='z'){
    this.add(new T.CylinderGeometry(r,r,d,n),m,x,y,z,axis=='z'?pi/2:0,0,axis=='x'?pi/2:0);
  }
  arc(x,y,z,r,thick,m,start=0,radians=pi*2) {
    this.add(new T.TorusGeometry(r,thick,9,Math.max(6,Math.ceil(60*radians/(2*pi))),radians),m,x,y,z,0,0,start);
  }
  finish(wire=true) {
    let g=mergeGeometries(this.parts),root=new T.Group();
    let body=new T.Mesh(g,shell);body.castShadow=true;body.receiveShadow=true;root.add(body);
    if(wire){
      let edges=new T.EdgesGeometry(g,34);
      let front=new T.LineSegments(edges,edge),back=new T.LineSegments(edges,through);
      front.renderOrder=1;back.renderOrder=2;root.add(front,back);
    }
    for(const p of this.parts)p.dispose();
    return root;
  }
}
export function palmKit(){
  let k=new Kit();
  k.add(loft([[-.05,.306,.149],[.02,.365,.17],[.45,.492,.157],[.76,.477,.147],[.91,.418,.099],[.975,.38,.072]],broad),4);
  k.add(loft([[.006,.32,.154],[.04,.356,.19],[.38,.456,.184],[.66,.461,.167],[.88,.444,.138],[.92,.42,.12]],broad),7);
  for(let s of [-1,1]) {
    const poly=(pts,z,d,b,m)=>k.add(panel(pts.map(([x,y])=>[x*s,y]),z,d,b),m);
    poly([[.03,.095],[.315,.093],[.401,.32],[.293,.296],[.189,.193],[.03,.144]],.15,.048,.012,1);
    poly([[.34,.33],[.423,.364],[.477,.531],[.454,.78],[.307,.69],[.284,.566]],.119,.091,.014,1);
    poly([[.369,.378],[.397,.394],[.44,.525],[.427,.69],[.388,.652],[.403,.531]],.207,.013,.005,2);
    poly([[.18,.745],[.303,.71],[.441,.81],[.432,.89],[.196,.882]],.116,.063,.012,1);
    poly([[.012,.875],[.17,.884],[.191,.776],[.098,.763],[.033,.769]],.145,.051,.007,2);
    poly([[.037,.032],[.32,.05],[.423,.36],[.442,.717],[.352,.867],[.256,.844],[.31,.74],[.264,.398],[.06,.23]],-.2,.058,.014,1);
    poly([[.297,.698],[.373,.735],[.388,.431],[.292,.233],[.262,.254],[.321,.463]],-.219,.028,.008,2);
    k.strut([s*.115,.117,.216],[s*.289,.195,.217],.009,5);
    k.strut([s*.315,.366,.227],[s*.342,.568,.229],.007,5);
    for(let y of [.264,.784])k.disc(s*.339,y,.222,.021,.015,3,8);
    for(let i=0;i<3;i++){
      let y=.36+i*.106;
      k.strut([s*.432,y,.12],[s*.486,y+.035,.05],.021,3);
      k.strut([s*.486,y+.035,.05],[s*.459,y+.07,-.119],.016,i==1?3:2);
    }
  }
  k.add(panel([[-.09,.135],[-.242,.41],[-.275,.685],[-.196,.867],[.194,.867],[.272,.685],[.242,.41],[.09,.135]],-.226,.048,.016),1);
  for(let j=0;j<4;j++)k.strut([-.158,.76-j*.052,-.249],[.158,.76-j*.052,-.249],.009,j?4:5);
  k.disc(0,.436,-.245,.174,.024,4,8);
  k.disc(0,.436,-.263,.135,.024,2,8);
  k.disc(0,.436,-.28,.103,.022,0,8);
  k.arc(0,.436,-.294,.083,.008,5);
  const y=.493;
  for(let [z,r,h,m,n] of [[.184,.322,.08,7,24],[.22,.296,.043,1,48],[.243,.264,.03,2,72],[.257,.248,.021,3,72],[.273,.226,.012,0,72],[.3,.19,.015,0,48],[.308,.169,.014,5,48],[.316,.14,.01,6,64]])k.disc(0,y,z,r,h,m,n);
  for(let i=0;i<12;i++){
    let t=i*pi/6;
    k.arc(0,y,.278,.23,.006,i%3?8:2,t+.025,.453);
    k.disc(.28*Math.cos(t),y+.28*Math.sin(t),.244,.009,.009,4,6);
  }

  k.arc(0,y,.25,.277,.012,1);k.arc(0,y,.267,.25,.005,8);
  for(let i=0;i<68;i++){
    let t=i*pi/34;
    k.strut([.211*Math.cos(t),y+.211*Math.sin(t),.283],[.23*Math.cos(t+.018),y+.23*Math.sin(t+.018),.283],.0038,3);
  }
  for(let s of [-1,1]){
    for(let j=0;j<3;j++){
      k.strut([s*(.105+.019*j),.135-j*.018,.218],[s*(.297+.008*j),.222-j*.018,.215],.0056,7);
      k.strut([s*.336,.585+j*.037,.226],[s*.386,.634+j*.037,.226],.006,7);
    }
    for(let x of [.106,.32]){
      const h=x>.2?.873:.929;
      k.disc(s*x,h,.137,.09,.05,7,24,'z');
      k.disc(s*x,h,.17,.083,.026,1,24,'z');
      k.arc(s*x,h,.179,.057,.006,7);
    }
    for(let y1 of [.264,.784]){
      k.disc(s*.339,y1,.234,.013,.007,4,6);
      k.disc(s*.339,y1,.239,.007,.004,8,6);
    }
  }
  k.arc(0,y,.306,.187,.009,8);k.arc(0,y,.325,.144,.004,6);
  return k.finish();
}
export function rotor(){
  let k=new Kit();
  for(let i=0;i<42;i++){
    let t=i*pi/21;
    k.arc(0,0,0,.255,.0024,i%7==0?6:3,t,i%7?.065:.12);
  }
  for(let j=0;j<3;j++) k.arc(0,0,.008,.206,.005,6,j*2.094,.63);
  return k.finish(false);
}
export function fingerKit(l,w,level,thumb=false){
  const k=new Kit(),tip=level===2,base=level===0;
  // The internal sleeve continues through the annular seams. Each collar turns with its own joint.
  const loop=(y,r,h,alloy,tilt=0)=>{
    let b=Math.min(.0045,h*.34);
    let profile=[[y-h*.5,r-.045],[y-h*.5+b,r],[y+h*.5-b,r],[y+h*.5,r-.045]];
    k.add(loft(profile.map(([y,r])=>[y,r*w,r*w*.995,0,0,0,tilt]),smooth),alloy);
  };
  let boot=new T.SphereGeometry(w*.966,24,16).scale(.986,.928,.98);
  k.add(boot,4);
  k.add(loft([[0,.9*w,.87*w],[.024,.964*w,.963*w],[l-.068,.844*w,.85*w],[tip?l-.035:l,.72*w,.7*w]],smooth),10);
  for(let side of [-1,1]){
    for(let [r,x,c] of [[.68,.818,7],[.549,.895,1],[.438,.945,0],[.31,.986,3],[.175,1.026,4],[.101,1.034,8]]){
      k.disc(side*x*w,0,0,r*w,w*.085,c,c==4?6:24,'x');
    }
  }
  let start=(base?.077:.303)*w;
  const end=tip?l:l-w*.3;
  let overlap=tip?.029:.018;
  for(let i=0;i<3;i++)loop(start-.012-i*.014,.989-.047*i,.009,i===1?0:10);
  if(!tip){
    loop(l-.032,.902,.033,7);loop(l-.012,.858,.012,3);
  }
  function casing(a,b,r,h,material,slant,cap=false){
    let rows=[
      [a,r*.911],[a+.004,r*.985],[a+.011,r],[a+(b-a)*.34,r*.997],
      [a+(b-a)*.55,(r+h)*.485],[a+(b-a)*.74,h*.987],
      [b-.012,h],[b-.004,h*.976],[b,h*.92]
    ];
    if(cap)rows=[
      [a,r*.92],[a+.007,r*.995],[a+.014,r],[a+(b-a)*.38,r*.968],
      [b-w*.83,h*1.03],[b-w*.61,h*.999],[b-w*.384,h*.93],
      [b-w*.22,h*.789],[b-w*.115,h*.623],[b-w*.045,h*.405],[b-.007,h*.192],[b,h*.077]
    ];
    k.add(loft(rows.map(([y,v])=>[y,w*v,w*v*(thumb?1.045:1.01),0,0,0,slant*(1-(y-a)/(b-a))]),smooth),material);
  }
  if(tip){
    casing(start,end,1.04,.945,1,-.007,true);
    loop(start+.021,1.048,.009,2,-.005);
    for(let i=0;i<3;i++){
      let y=start+.04+i*.012;
      loop(y,1.028-i*.009,.005,i===1?3:7,-.001);
    }
    for(let j=-3;j<=3;j++){
      let y=end-w*(.938+j*.107),xx=w*(.512-.011*j*j);
      k.strut([-xx,y,w*.955],[xx,y,w*.955],.0042,7);
    }
  } else {
    let split=start+(end-start)*(base?.63:.49);
    casing(start,split,1.055,.978,base?1:2,-.008);
    loop(start+.018,1.055,.014,base?2:3,-.007);
    loop(split+.003,.974,.018,7);
    casing(split+.01,end,1.015,.928,1,-.003);
    loop(split+.026,1.02,.007,base?7:2);
    loop(end-.028,.984,.009,base?2:7);
    loop(end-.011,.962,.012,7);
    for(let side of [-1,1]){
      const x=side*w*.985;
      k.strut([x,start+.046,.0],[x,split-.023,.0],w*.112,7);
      k.strut([x*1.064,start+.048,.0],[x*1.064,split-.025,.0],w*.043,base?2:8);
      k.disc(x*1.087,start+.052,0,w*.071,w*.03,3,8,'x');
    }
    if(base){
      for(let j=0;j<4;j++){
        const y=start+.075+j*.025;
        k.strut([-w*.346,y,w*1.005],[w*.346,y,w*1.005],.0057,7);
        k.strut([-w*.31,y-.0054,w*1.005],[w*.31,y-.0054,w*1.005],.0024,j===0?2:1);
      }
      for(let side of [-1,1]){
        k.disc(side*w*.36,split+.066,w*.952,.009,.009,3,8);
        k.disc(side*w*.36,split+.066,w*1.003,.005,.003,4,6);
      }
    }
  }
  return k.finish();
}

export function armKit(){
  const k=new Kit();
  // The wrist starts at zero, the elbow is below it.
  k.add(loft([[-2.72,.385,.358],[-2.49,.459,.402],[-1.77,.48,.415],[-.8,.38,.332],[-.27,.328,.244],[0,.29,.18]],smooth),4);
  for(let i=0;i<6;i++) k.ring(-.045-i*.05,.322+i*.009,.214+i*.013,.038,i==2?2:i%2?7:1);
  k.ring(-.19,.374,.266,.008,5,.002);
  k.ring(-.342,.412,.321,.116,1,.016,0,0,.03);
  k.ring(-.42,.426,.343,.045,2,.012,0,0,.03);
  k.ring(-.448,.421,.339,.015,5,.003,0,0,.03);
  k.add(loft([[-2.72,.393,.377],[-2.48,.498,.447],[-1.73,.524,.461],[-1.45,.515,.448],[-.7,.443,.378],[-.543,.439,.359],[-.465,.405,.318]],smooth),7);
  for(let j=0;j<4;j++){
    let y=-.51-.492*j,w=.428+Math.min(j,2)*.044,d=.36+Math.min(j,2)*.043;
    k.add(loft([[y-.463,w*.979,d*.99,0,0,-.133],[y-.431,w*1.079,d*1.024,0,0,-.133],[y-.355,w*1.07,d*1.034,0,0,-.12],[y-.039,w*1.023,d,0,0,-.106],[y,w*.98,d*.98,0,0,-.105]],smooth),1);
    k.ring(y-.432,w*1.064,d*1.03,.033,j==0?2:3,.007,0,0,-.128);
    k.ring(y-.468,w*1.019,d*.992,.008,5,.001,0,0,-.129);
  }
  for(let s of [-1,1]){
    k.disc(.338*s,-.111,0,.148,.083,0,24,'x');
    k.disc(.383*s,-.111,0,.107,.016,2,24,'x');
    k.disc(.398*s,-.111,0,.073,.019,3,16,'x');
    k.disc(.412*s,-.111,0,.047,.01,5,16,'x');
    for(let front of [1,-1]){
      const plate=(pts,z,d,b,m)=>k.add(panel(pts.map(([x,y])=>[x*s,y]),z,d,b),m,0,0,0,0,front<0?pi:0);
      plate([[.154,-.645],[.284,-.688],[.355,-.977],[.422,-1.498],[.45,-1.932],[.327,-2.212],[.229,-1.94],[.246,-1.202]],.309,.1,.016,2);
      plate([[.285,-.872],[.38,-1.397],[.405,-1.88],[.362,-1.767],[.327,-1.267]],.412,.019,.005,0);
      plate([[.30,-1.016],[.348,-1.35],[.372,-1.653],[.352,-1.57]],.433,.006,.002,5);
      plate([[.006,-.562],[.126,-.64],[.205,-1.263],[.184,-1.762],[.094,-1.982],[.018,-1.792]],.359,.094,.014,1);
      k.strut([s*.128,-.813,front*.477],[s*.165,-1.331,front*.477],.008,5);
      k.strut([s*.166,-1.338,front*.477],[s*.079,-1.77,front*.477],.009,3);
    }
    k.strut([s*.426,-.684,.103],[s*.512,-1.505,.137],.047,0);
    k.strut([s*.463,-.97,.117],[s*.533,-1.697,.153],.019,8);
    for(let j=0;j<5;j++)k.strut([s*.387,-.582-j*.063,.251],[s*.42,-.61-j*.063,.187],.015,j==0?5:0);
  }
  for(let j=0;j<7;j++)k.strut([-.065,-.78-j*.052,.477],[.065,-.78-j*.052,.477],.012,j<2?5:4);
  k.ring(-2.53,.532,.479,.121,2,.018);
  k.ring(-2.62,.515,.468,.041,0,.007);k.ring(-2.657,.515,.466,.012,5,.003);
  k.ring(-2.719,.518,.465,.092,1,.014);
  k.disc(0,-2.84,0,.36,.79,0,24,'x');
  for(let s of [-1,1])k.disc(s*.428,-2.84,0,.226,.077,2,24,'x');
  return k.finish();
}
