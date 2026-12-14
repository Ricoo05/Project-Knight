import * as T from './lib/three.module.min.js';
import {HDRLoader} from './lib/HDRLoader.js';
export const uni={
 time:{value:0},energy:{value:0},glass:{value:0},
 primary:{value:new T.Vector3()},secondary:{value:new T.Vector3()},signal:{value:new T.Vector3()}
};
export const schemes=[
 [[.415,.0055,.006],[.84,.448,.126],[.004,.66,1.34],0x73deff,0],
 [[.013,.19,.36],[.095,.64,.87],[.007,.79,1.1],0x49e3ff,1],
 [[.22,.022,.45],[.86,.069,.223],[.23,.27,1.07],0xbc95ff,.47],
 [[.64,.72,.84],[.069,.094,.13],[.035,.89,.6],0x72ffd4,.17]
];
export const edge=new T.LineBasicMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending});
export const through=new T.LineBasicMaterial({transparent:true,depthTest:false,depthWrite:false,blending:T.AdditiveBlending});
export function palette(i){
 const [a,b,c,tint,g]=schemes[i];
 uni.primary.value.fromArray(a);uni.secondary.value.fromArray(b);uni.signal.value.fromArray(c);uni.glass.value=g;
 edge.color.setHex(tint);through.color.setHex(tint);
 edge.opacity=.018+.258*g;through.opacity=.004+.078*g;
 edge.visible=g>0;through.visible=g>.2;
}
export const shell=new T.MeshPhysicalMaterial({clearcoat:.64,clearcoatRoughness:.154,metalness:.85,roughness:.26});
shell.onBeforeCompile=prog=>{
 Object.assign(prog.uniforms,uni);
 prog.vertexShader='attribute float alloy; varying float M; varying vec3 localPos,worldPos;\n'+prog.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nM=alloy;localPos=position;worldPos=(modelMatrix*vec4(position,1.)).xyz;');
 prog.fragmentShader=`
 varying float M;
 varying vec3 worldPos,localPos;
 uniform vec3 primary,secondary,signal;
 uniform float time,energy,glass;
 float random2(vec2 s){vec3 p=fract(vec3(s.xyx)*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
 `+prog.fragmentShader.replace('#include <metalnessmap_fragment>',`
    #include <metalnessmap_fragment>
    float mat=floor(M+.5);
    vec2 uvMetal=vec2(localPos.x+localPos.z*.63,localPos.y+localPos.z*.16);
    float grain=random2(floor(uvMetal*440.))-.5;
    float brush=random2(floor(uvMetal*vec2(7.,730.)))-.5;
    float scratches=smoothstep(.97,1.,random2(floor(vec2(uvMetal.x*13.,uvMetal.y*336.+uvMetal.x*43.))));
    float coat=1.;
    vec3 albedo=primary;
    roughnessFactor=.242+grain*.047+brush*.018;
    metalnessFactor=.775;
    if(mat==0.){albedo=vec3(.045,.056,.073);roughnessFactor=.38;metalnessFactor=.84;coat=.12;}
    if(mat==2.){albedo=secondary;roughnessFactor=.257+brush*.086;metalnessFactor=.95;coat=.36;}
    if(mat==3.){albedo=vec3(.25,.29,.34);roughnessFactor=.27+brush*.07;metalnessFactor=.957;coat=.22;}
    if(mat==4.){albedo=vec3(.008,.011,.016);metalnessFactor=.14;roughnessFactor=.59;coat=0.;}
    if(mat==7.){albedo=primary*.33;roughnessFactor=.31;coat=.57;}
    if(mat==8.){albedo=vec3(.65,.68,.7);metalnessFactor=.98;roughnessFactor=.21;coat=.13;}
    if(mat==9.){albedo=primary*.82;roughnessFactor=.31;}
    if(mat==10.){albedo=vec3(.05,.066,.085);roughnessFactor=.42+.22*sin(uvMetal.y*550.);coat=.06;}
    if(mat==5.||mat==6.){albedo=vec3(.05);metalnessFactor=.1;}
    if(mat==5.)totalEmissiveRadiance=signal*(2.7+2.*energy)+.018;
    if(mat==6.) {
       float rad=length(localPos.xy-vec2(0.,.493));
       float ring=smoothstep(.112,.153,rad);
       float cell=.87+.13*sin(550.*rad);
       totalEmissiveRadiance=mix(vec3(1.45,4.,6.),signal*2.5,ring)*cell*(1.+energy);
    }
    diffuseColor.rgb=albedo*(1.+grain*.11+brush*.026)+scratches*.018*coat;
    roughnessFactor+=scratches*.087;
 `).replace('#include <lights_physical_fragment>',`
    #include <lights_physical_fragment>
    material.clearcoat*=coat;
 `).replace('#include <opaque_fragment>',`
    float wave=exp(-pow(abs((fract(worldPos.y*.265-time*.145)-.5)*16.),2.));
    float thin=exp(-pow(abs((fract(worldPos.y*.265-time*.145)-.5)*215.),2.));
    float rim=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.6);
    float scan=sin(gl_FragCoord.y*1.76+time*3.);
    outgoingLight+=signal*((.014+.21*glass)*wave+.145*thin+rim*(.046+glass*.74)+glass*.074);
    outgoingLight*=1.+scan*(.019+.13*glass);
    outgoingLight+=glass*signal*.022*scan;
    #include <opaque_fragment>
 `);
};
export function lightRig(r,sc,palm){
 r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.064;
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;
 new HDRLoader().load('./lib/studio.hdr',tex=>{
   tex.mapping=T.EquirectangularReflectionMapping;
   sc.environment=tex;
   sc.environmentIntensity=.80;
   sc.environmentRotation.y=1.32;
 },undefined,e=>console.error('Studio light failed',String(e)));
 const softbox=(color,amp,x,y,z)=>{
   let light=new T.DirectionalLight(color,amp);light.position.set(x,y,z);sc.add(light);return light;
 };
 const key=softbox(0xffecdb,2.28,-3.5,4.1,3.1);
 key.castShadow=true;key.shadow.mapSize.set(1024,1024);
 Object.assign(key.shadow.camera,{left:-2.9,right:2.9,top:2.9,bottom:-2.9,near:.1,far:13});
 key.shadow.normalBias=.006;key.shadow.bias=-.00032;
 softbox(0x88d8ff,4.8,2.3,1.8,-2.45);
 softbox(0xff9e53,3.7,-1.54,-1.9,-2);
 sc.add(new T.HemisphereLight(0xbbdaff,0x967565,.45));
 const led=new T.PointLight(0x76e8ff,.043,.73,1.95);led.position.set(0,.493,.484);palm.add(led);
}
