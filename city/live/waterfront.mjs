import * as T from "three";
import {mesh,pi} from "../shapes.mjs";
import {textures} from "../surfaces.mjs";
import {bank} from "./districts.mjs";
import {ground} from "./scene.mjs";

// River follows the same local seam as the map. Static parallax is from the
// eye ray, moving ripples are driven by simulation time, not render frames.
export function river(w,k){
  if(!w.river)return null;
  const geometry=new T.PlaneGeometry(1,1,200,48);
  const pts=geometry.attributes.position;
  for(let i=0;i<pts.count;i++){
    const x=pts.getX(i)*320;
    const z=bank(w,x)-(.5-pts.getY(i))*(90+bank(w,x));
    pts.setXYZ(i,x,ground(w,x,z)+.056,z);
  }
  geometry.computeVertexNormals();
  const time={value:0};
  const surface=new T.ShaderMaterial({
    uniforms:{eyeSky:{value:textures.sky},wave:{value:textures.earthN},time},side:T.DoubleSide,
    vertexShader:"varying vec3 vPoint;void main(){vPoint=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
    fragmentShader:
    "uniform sampler2D wave,eyeSky;uniform float time;varying vec3 vPoint;"+
    "void main(){"+
    "vec3 dir=normalize(vPoint-cameraPosition);"+
    "vec2 uv=vPoint.xz;"+
    "vec2 a=texture2D(wave,uv*vec2(.034,.125)+vec2(time*.028,-time*.022)).rg;"+
    "vec2 b=texture2D(wave,uv*vec2(.08,.32)-vec2(time*.016,-time*.013)).rg;"+
    "float h=sin(uv.y*7.+uv.x*.6+time*1.72+sin(uv.x*2.1));"+
    "vec2 n=(a+b-1.)*vec2(.12,.27)+vec2(.004,.016)*h;"+
    "vec3 norm=normalize(vec3(n.x,1.,n.y));"+
    "vec3 r=reflect(dir,norm);"+
    "vec2 st=vec2(atan(r.z,r.x)*.15915494+.5,.5+asin(clamp(r.y,0.,1.))*.31831);"+
    "vec3 sky=textureLod(eyeSky,st,1.8).rgb;"+
    "float f=.16+.53*pow(1.-max(0.,-dot(dir,norm)),4.);"+
    "float glint=pow(max(0.,dot(r,normalize(vec3(-.6,1.15,-.41)))),75.);"+
    "vec3 color=mix(vec3(.022,.083,.087),sky*vec3(.42,.54,.58),f)+glint*vec3(.84,.79,.62);"+
    "gl_FragColor=vec4(color,.08);}"} );
  mesh(k.group,geometry,surface,false);
  for(let i=-119;i<120;i+=2){
    const z=bank(w,i),yaw=-Math.atan2(bank(w,i+1)-bank(w,i-1),2);
    k.box([i,ground(w,i,z)+.05,z+.20],[2.22,.32,.48],0x978e7d,yaw);
  }
  for(const side of [-1,1]){
    const x=side*114;
    k.box([x,5,-52],[10.5,1.3,91],0xa29788);
    for(let j=-84;j<=-22;j+=17){
      for(const sign of [-1,1])k.post([x+sign*3.8,2,j],.67,6,0xbbb3a6);
      k.box([x,3.99,j],[9.9,.92,2.3],0x9d9386);
    }
    for(const sign of [-1,1]){
      k.box([x+sign*5,6,-52],[.24,.63,91],0xa79e89);
      k.box([x+sign*5.1,6.68,-52],[.084,.11,91],0x56453a);
      for(let j=-97;j<-10;j+=1.41)k.post([x+sign*5.1,6.38,j],.044,.6,0x68533f);
    }
  }
  // Opposite quay, outside the 200 x 120 m navigable region.
  for(let i=-125;i<=125;i+=5){
    k.box([i,-.08,-89.8],[4.99,.84,2.4],0x8a877c);
    k.post([i,1,-88.76],.058,1.3,0x374842);
    k.box([i+2.5,1.62,-88.76],[5.1,.081,.069],0x534940);
  }
  return time;
}

export function roofline(w,k){
  if(!w.passages)return;
  const pos=[],colors=[];
  function face(a,b,c,tint){
    const color=new T.Color(tint);
    pos.push(...a,...b,...c);
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);
  }
  for(const o of w.buildings){
    if(o.flat)continue;
    const {x,z,rx,rz}=o,y=o.y+o.ry+.025;
    const h=1.05+.15*rx;
    const tile=[0x565655,0x404444,0x663e31,0x61605b][o.design];
    for(const sign of [-1,1]){
      const corner=[x+sign*rx,y,z-rz],corner2=[x+sign*rx,y,z+rz];
      face(corner,[x+sign*rx,y+h,z],corner2,tile);
      const e=z+sign*rz;
      const a=[x-rx-.28,y,e],b=[x+rx+.28,y,e],c=[x-rx-.28,y+h,z],d=[x+rx+.28,y+h,z];
      face(a,b,c,tile);face(b,d,c,tile);
      k.rod(a,b,.14,0x494a49);
      for(let j=0;j<16;j++){
        const t=j/16;
        k.rod([a[0],y+t*h,e-t*sign*rz],[b[0],y+t*h,e-t*sign*rz],.065,tile);
      }
    }
    k.rod([x-rx-.33,y+h,z],[x+rx+.33,y+h,z],.19,0x555249);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();mesh(k.group,geo,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}));
  for(const [i,g] of w.passages.entries()){
    const {x,z,y,span,width}=g;
    const top=y+.21;
    k.box([x,top,z],[width,.4,span],0x595351);
    k.box([x,y+.08,z],[width-.31,.12,span-.16],0x93846e);
    for(const side of [-1,1]){
      const u=x+side*(width/2+.028);
      k.sign(["安居里","花园里","青石巷","竹影里","书院巷"][i%5],[u,y+.41,z],2.39,.59,side*pi/2,"#244a4a","#f5e8c6");
      for(let j=-1;j<=1;j++)k.box([x+side*width*.28,y+.02,z+j*.92],[.68,.029,.089],0xffeab3);
    }
  }
}
