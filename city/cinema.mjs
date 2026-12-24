import * as T from "three";
import {textures} from "./surfaces.mjs";

const passVertex=`
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
const skyVertex=`
  varying vec3 vDir;
  void main(){
    vDir=position;
    vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
    gl_Position=p.xyww;
  }
`;
const skyFragment=`
  uniform sampler2D hdri;
  uniform vec3 lightDir;
  varying vec3 vDir;
  void main(){
    vec3 d=normalize(vDir);
    vec2 st=vec2(atan(d.z,d.x)*.15915494+.5,.5+asin(clamp(d.y,-1.,1.))*.31831);
    vec3 cloud=textureLod(hdri,st,0.).rgb;
    float v=max(dot(d,lightDir),0.);
    float h=smoothstep(-.03,.43,d.y);
    vec3 c=mix(vec3(.68,.71,.73),cloud*vec3(.85,1.,1.10)*1.33,h);
    c+=vec3(1.,.63,.28)*(.63*pow(v,5.)+1.9*pow(v,72.)+6.*pow(v,1700.));
    c+=vec3(13.,10.,6.)*smoothstep(.99985,.999935,v);
    gl_FragColor=vec4(c,1.);
  }
`;

// Coarse sky visibility integral, then bilateral-style compositing in HDR.
const shafts=`
  varying vec2 vUv;
  uniform sampler2D ztex;
  uniform vec2 sun;
  uniform float rays;
  float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
  void main() {
    vec2 stepUV=(sun-vUv)*(.64/36.);
    vec2 p=vUv+stepUV*hash(gl_FragCoord.xy);
    float light=0.;
    for(int i=0;i<36;i++){
      if(p.x<0.||p.x>1.||p.y<0.||p.y>1.)break;
      float z=texture2D(ztex,p).r;
      light+=smoothstep(.99965,.99999,z)*(1.-float(i)/52.);
      p+=stepUV;
    }
    gl_FragColor=vec4(vec3(light/24.*rays),1.);
  }
`;

const final=`
  varying vec2 vUv;
  uniform sampler2D hdr,ztex,beams;
  uniform vec2 sun,pixel;
  uniform float rays,aspect;
  uniform float tier;
  uniform mat4 projection,unproject;
  uniform mat3 rotation;
  uniform vec3 up;
  float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
  float metres(vec2 p) {
    float z=texture2D(ztex,p).x*2.-1.;
    return projection[3][2]/(z+projection[2][2]);
  }
  vec3 view(vec2 uv,float depth){
    vec4 h=unproject*vec4(uv*2.-1.,1.,1.);
    return h.xyz*depth;
  }
  vec3 ssr(vec3 origin,vec3 c,float strength){
    vec3 reflected=reflect(normalize(origin),up);
    float t=.18;
    float noise=hash(gl_FragCoord.xy);
    vec3 result=c;
    for(int i=0;i<22;i++){
      t=t*1.22+.18;
      vec3 q=origin+reflected*t;
      vec4 pp=projection*vec4(q,1.);
      vec2 uv=pp.xy/pp.w*.5+.5;
      if(min(uv.x,uv.y)<.002||max(uv.x,uv.y)>.998||pp.w<.0)break;
      float delta=-q.z-metres(uv);
      if(delta>0. && delta<.35+t*.48){
        vec2 edge=smoothstep(vec2(0.),vec2(.1),min(uv,1.-uv));
        vec2 warp=(noise-.5)*pixel*2.7;
        vec3 reflection=texture2D(hdr,uv+warp).rgb;
        result=mix(c,min(reflection,vec3(1.45)),edge.x*edge.y*strength*.48);
        break;
      }
    }
    return result;
  }
  vec3 film(vec3 x) {
    x=max(vec3(0.),x-.004);
    return (x*(2.31*x+.056))/(x*(2.17*x+.59)+.19);
  }
  void main(){
    vec2 p=vUv;
    vec4 sample0=texture2D(hdr,p);
    vec3 c=sample0.rgb;
    float depth=metres(p);
    float grain=hash(gl_FragCoord.xy);
    if(depth<98.){
      if(tier>.5&&sample0.a<.95)c=ssr(view(p,depth),c,1.-sample0.a);
      float ao=0.;
      for(int j=0;j<10;j++){
        if(tier<.5&&j>=4)break;
        float t=float(j)+grain;
        vec2 shift=vec2(cos(t*2.4),sin(t*2.4))*pixel*(2.+t*1.45);
        float diff=(depth-metres(p+shift))/min(.92,.10+depth*.035);
        ao+=smoothstep(.08,.37,diff)*(1.-smoothstep(.68,2.85,diff));
      }
      c*=1.-.42*ao/(tier<.5?4.:10.);
    }
    vec2 fromSun=(p-sun)*vec2(aspect,1.);
    float r=length(fromSun);
    float light=tier<.5?0.:texture2D(beams,p).r;
    vec3 glow=vec3(1.,.66,.34);
    c+=glow*(.45*light*exp(-r*2.4)+.019*rays*exp(-r*5.));
    vec3 bright=vec3(0.);
    for(int j=0;j<8;j++){
      if(tier<.5)break;
      float theta=float(j)*2.4;
      vec2 offset=vec2(cos(theta),sin(theta))*pixel*(3.+float(j)*1.65);
      bright+=max(texture2D(hdr,p+offset).rgb-.89,vec3(0.));
    }
    c+=min(bright*.011,vec3(.15));
    vec2 v=p*(1.-p.yx);
    float vig=pow(16.*v.x*v.y,.115);
    c*=mix(.50,1.,vig);
    c=film(c*.96);
    float y=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(y),c,.91);
    c=c*vec3(1.02,1.,.97)+vec3(.005,.012,.023)*(1.-y);
    c+=(grain-.5)*.0065;
    gl_FragColor=vec4(clamp(c,0.,1.),1.);
    #include <colorspace_fragment>
  }
`;

export function cinema(renderer,scene,camera,quality) {
  const lightDir=new T.Vector3(-1,.32,-.27).normalize();
  const sky=new T.Mesh(new T.SphereGeometry(1,32,16),new T.ShaderMaterial({
    uniforms:{hdri:{value:textures.sky},lightDir:{value:lightDir}},
    vertexShader:skyVertex,fragmentShader:skyFragment,side:T.BackSide,depthWrite:false
  }));
  sky.frustumCulled=false;sky.renderOrder=10000;scene.add(sky);
  const high=renderer.extensions.has("EXT_color_buffer_float");
  const rt=new T.WebGLRenderTarget(1,1,{samples:quality?4:0,type:high?T.HalfFloatType:T.UnsignedByteType,depthTexture:new T.DepthTexture(1,1)});
  const rays=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const fxCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const uniforms={
    hdr:{value:rt.texture},ztex:{value:rt.depthTexture},beams:{value:rays.texture},
    sun:{value:new T.Vector2()},pixel:{value:new T.Vector2()},rays:{value:0},aspect:{value:1},tier:{value:quality?2:1},
    projection:{value:camera.projectionMatrix},unproject:{value:camera.projectionMatrixInverse},
    rotation:{value:new T.Matrix3()},up:{value:new T.Vector3()}
  };
  const make=fragmentShader=>new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms,fragmentShader,vertexShader:passVertex,depthTest:false,depthWrite:false
  }));
  const beamPass=make(shafts),finish=make(final);
  function setQuality(level){
    const samples=level===2?Math.min(4,renderer.capabilities.maxSamples):0;
    if(rt.samples!==samples){rt.dispose();rt.samples=samples}
    uniforms.tier.value=level;
  }
  function resize(width,height){
    rt.setSize(width,height);
    rays.setSize(Math.ceil(width/3),Math.ceil(height/3));
    uniforms.pixel.value.set(1/width,1/height);
    uniforms.aspect.value=width/height;
  }
  function render() {
    renderer.setRenderTarget(rt);
    renderer.render(scene,camera);
    uniforms.rotation.value.setFromMatrix4(camera.matrixWorldInverse);
    uniforms.up.value.set(0,1,0).applyMatrix3(uniforms.rotation.value);
    const light=lightDir.clone().applyMatrix3(uniforms.rotation.value);
    uniforms.rays.value=T.MathUtils.smoothstep(-light.z,.30,.94);
    light.z=Math.min(-.12,light.z);
    light.applyMatrix4(camera.projectionMatrix);
    uniforms.sun.value.set(.5+light.x*.5,.5+light.y*.5);
    if(uniforms.tier.value>0){renderer.setRenderTarget(rays);renderer.render(beamPass,fxCamera)}
    renderer.setRenderTarget(null);renderer.render(finish,fxCamera);
  }
  return {lightDir,resize,render,setQuality};
}
