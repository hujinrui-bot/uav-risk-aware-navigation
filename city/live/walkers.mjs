import * as T from "three";
import {kit,mesh,pi} from "../shapes.mjs";

// Synthetic adult pedestrian with a rain umbrella. The body is articulated,
// steps depend on distance actually travelled, not a free-running loop.
export function walker(o){
  const root=new T.Group(),torso=new T.Group(),body=kit(torso);
  root.add(torso);
  const clothes=[0x5d543e,0x616b70,0xa18669,0x334651,0x783a31,0xb2a798][o.id%6];
  const shade=[0x883d37,0x333f46,0xb38a4f,0x345c52,0x6d516d,0xc9b8a5][o.id%6];
  const pants=o.id%2?0x2f3542:0x37302d,skin=0xc79172;
  const {post,rod,ball}=body;
  ball([0,.28,0],[.149,.348,.218],clothes);
  ball([-.044,.42,0],[.16,.135,.226],clothes);
  ball([-.128,.282,0],[.096,.232,.195],0x443e3b);
  post([0,.57,0],.063,.129,skin);
  ball([.015,.705,0],[.123,.148,.109],skin);
  ball([-.016,.752,0],[.14,.12,.122],0x292421);
  ball([-.079,.68,0],[.092,.10,.109],0x282420);
  for(const side of [-1,1]){
    ball([.121,.72,side*.054],[.025,.019,.033],0x433830);
    rod([0,.457,side*.177],[.096,.18,side*.254],.065,clothes);
    rod([.096,.18,side*.254],[.235,.285,side*.077],.054,clothes);
    ball([.236,.283,side*.075],[.056,.064,.052],skin);
  }
  rod([.254,.211,.057],[.096,1.43,0],.014,0x3e4145);
  // Radial scallops, panel seams and a shallow crown.
  const pos=[];
  const point=(a,u)=>[.073+.655*Math.cos(a)*u,1.43-.32*u*u+.027*Math.cos(10*a)*u,.655*Math.sin(a)*u];
  for(let j=0;j<60;j++){
    const a=pi*j/30,b=pi*(j+1)/30;
    for(let k=0;k<4;k++){
      const p=point(a,k*.25),q=point(b,k*.25),r=point(a,k*.25+.25),s=point(b,k*.25+.25);
      pos.push(...p,...q,...r,...r,...q,...s);
      if(j%6===0)rod(p,r,.006,0x8e8477);
    }
  }
  const cloth=new T.BufferGeometry();
  cloth.setAttribute("position",new T.Float32BufferAttribute(pos,3));cloth.computeVertexNormals();
  mesh(torso,cloth,new T.MeshStandardMaterial({color:shade,roughness:.58,side:T.DoubleSide}));
  body.finish();
  const legs=[];
  for(const sign of [-1,1]){
    const hip=new T.Group(),knee=new T.Group();
    root.add(hip);hip.position.z=.105*sign;
    hip.add(knee);knee.position.y=-.421;
    const thigh=kit(hip),shin=kit(knee);
    thigh.rod([0,.06,0],[0,-.436,0],.097,pants);thigh.finish();
    shin.rod([0,.02,0],[0,-.405,0],.078,pants);
    shin.ball([.055,-.405,0],[.137,.055,.072],0x30292a);
    shin.box([.055,-.441,0],[.224,.019,.126],0x8c8277);
    shin.finish();
    legs.push({sign,hip,knee});
  }
  root.userData.animate=(a,t)=>{
    const horizontal=o.a[1]===o.b[1];
    const step=(horizontal?a.x:a.z)*pi/.68+o.id;
    const v=Math.min(1,Math.hypot(a.vx,a.vz)/1.28);
    const yaw=Math.atan2(o.a[1]-o.b[1],o.b[0]-o.a[0]);
    root.rotation.y=yaw+pi*(.5-.5*Math.tanh(8*Math.cos(o.phase+t*o.omega)));
    for(const {sign,hip,knee} of legs){
      const phase=Math.sin(step)*sign;
      hip.position.y=-.31+.016*v*Math.cos(2*step);
      hip.rotation.z=.39*v*phase;
      knee.rotation.z=-.51*v*Math.max(0,Math.cos(step)*sign);
    }
    torso.position.y=-.31+.016*v*Math.cos(2*step);
    torso.rotation.x=.036*Math.cos(step)*v;
    torso.rotation.y=.066*Math.sin(step)*v;
  };
  root.userData.animate({x:o.a[0],z:o.a[1],vx:0,vz:0},0);
  return root;
}
