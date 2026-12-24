import * as T from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {kit,mesh,pi} from "../shapes.mjs";

const palette=[0x748593,0xc1bdb4,0x87352e,0xe1ded8,0x313942,0x435a60,0x27374e,0x969894];

function cabin(group,van,color,glass){
  const shape=van?
    [[-1.99,1.18],[-1.94,2.78],[1.18,2.78],[2.13,1.56],[2.23,1.18]]:
    [[-2.03,.95],[-1.05,1.52],[-.73,1.63],[.58,1.62],[1.53,.95]];
  const geo=new T.ExtrudeGeometry(new T.Shape(shape.map(([x,y])=>new T.Vector2(x,y))),
    {depth:1.71,bevelEnabled:true,bevelSegments:3,bevelSize:.057,bevelThickness:.04});
  geo.translate(0,-(van?1.51:.85),-.855);
  mesh(group,geo,glass);
  const top=mesh(group,new RoundedBoxGeometry(van?3.21:1.66,.103,1.76,3,.064),color);
  top.position.set(van?-.38:-.11,van?1.32:.825,0);
}

function drone(k){
  k.ball([0,0,0],[.34,.153,.28],0xe4e1d8);
  k.box([.01,-.05,0],[.58,.118,.40],0xd45727);
  k.box([.27,-.16,0],[.16,.16,.19],0x292c2d);
  k.rod([.32,-.175,0],[.375,-.175,0],.05,0x0f1620);
  for(const a of [-.49,.49])for(const b of [-.49,.49]){
    k.rod([0,0,0],[a,0,b],.045,0x242827);
    k.post([a,.045,b],.075,.157,0x44494b);
    k.post([a,.131,b],.278,.008,0x353837);
    k.post([a,.15,b],.042,.039,0x696d74);
    k.ball([a,-.064,b],[.059,.035,.059],a>0?0xff5721:0x6bf7b7);
    k.rod([a*.29,-.08,b*.35],[a*.43,-.26,b*.45],.017,0x222526);
  }
  for(const side of [-1,1])k.rod([-.32,-.26,side*.22],[.32,-.26,side*.22],.017,0x212623);
}

// Local +X points forward. Bumpers, roof and wheels stay inside the collision
// box. No downloaded car badges or copyrighted vehicle models are used.
export function vehicle(o){
  const group=new T.Group(),k=kit(group);
  if(o.kind==="drone"){drone(k);k.finish();return group}
  const van=o.kind==="traffic",lift=van?1.51:.85;
  const paint=van?[0xdacfc2,0x42606b,0xc6bb85][o.id%3]:palette[(Math.floor(Math.abs(o.x)*19)+(o.z>0?5:0))%palette.length];
  const color=new T.MeshStandardMaterial({color:paint,metalness:.35,roughness:.31});
  const glass=new T.MeshStandardMaterial({color:0x27323b,metalness:.67,roughness:.14,envMapIntensity:1.08});
  const body=mesh(group,new RoundedBoxGeometry(4.44,van?1.19:.80,1.94,3,.16),color);
  body.position.y=(van?.86:.642)-lift;
  cabin(group,van,color,glass);
  const box=(x,y,z,l,h,d,c)=>k.box([x,y-lift,z],[l,h,d],c);
  const rod=(x,y,z,z2,r,c)=>k.rod([x,y-lift,z],[x,y-lift,z2],r,c);
  for(const side of [-1,1]){
    for(const x of [-1.44,1.47]){
      const r=van?.39:.327;
      rod(x,r,.76*side,1.009*side,r,0x17191a);
      rod(x,r,1.01*side,1.019*side,r*.64,0x798086);
      rod(x,r,1.018*side,1.021*side,r*.57,0x303234);
      for(let i=0;i<6;i++){
        const angle=pi*i/3;
        rod(x+Math.sin(angle)*r*.33,r+Math.cos(angle)*r*.33,side*1.018,side*1.026,.063,0xa7acac);
      }
      rod(x,r,side*1.02,side*1.027,.059,0x77797b);
    }
    for(const x of [-1.01,.10,.86]){
      box(x,van?1.99:1.256,side*.90,.093,van?1.43:.54,.031,0x212425);
      box(x,van?.85:.645,side*.973,.011,van?.85:.49,.014,0x393b3b);
    }
    for(const x of [-.92,.226])box(x,van?1.13:.866,side*.973,.192,.035,.042,0x636764);
    box(.0,.30,side*.96,2.12,.083,.052,0x272c2c);
    box(.0,van?1.48:1.03,side*.900,van?3.72:2.97,.047,.044,0x222626);
    box(1.16,van?1.5:1.14,side*.963,.157,.10,.15,0x363b3b);
    box(2.209,van?1.03:.767,side*.625,.078,.148,.48,0xdadcd0);
    box(2.251,van?1.05:.78,side*.652,.016,.04,.34,0xfff5de);
    box(-2.201,van?1.14:.79,side*.646,.081,.152,.448,0x85201a);
    box(-2.248,van?1.16:.813,side*.652,.012,.048,.387,0xff5846);
    box(side*2.211,.4,0,.079,.156,1.70,0x383d3d);
    if(van)box(-.33,2.89,side*.68,3.07,.061,.062,0x242728);
    box(side*2.254,.6,0,.029,.156,.51,0x29517a);
  }
  box(2.227,.812,0,.027,van?.31:.156,.682,0x20262a);
  box(-2.227,.844,0,.03,.031,.844,0xa6adb2);
  box(-2.24,.357,0,.037,.029,1.49,0x898b8e);
  if(van){
    box(-1.994,1.949,0,.15,1.57,.094,paint);
    box(-1.994,2.66,0,.14,.046,1.45,0x991a11);
  }
  k.finish();
  return group;
}
