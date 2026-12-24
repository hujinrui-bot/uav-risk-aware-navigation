import * as T from "three";
import {mesh,pi,tau,vec} from "./shapes.mjs";

const lacquer=0xb52e18, gold=0xf9bc45, dark=0x50261e, jade=0x176067, stone=0xe1d4b6;
function side(i,x,y,z) {
  const c=Math.cos(i*pi/2),s=Math.sin(i*pi/2);
  return [x*c+z*s,y,z*c-x*s];
}

// A four-sided tiled roof, with concave slopes and upturned corner ridges.
function eaves(k,y,r,inner,rise) {
  const pos=[],colors=[];
  const tile=new T.Color();
  for(let f=0;f<4;f++) {
    function point(t,u) {
      const v=r+(inner-r)*u;
      return side(f,t*v,y+rise*(u*.5+u*u*.5)+Math.pow(Math.abs(t),5)*(1-u)*r*.138,v);
    }
    const n=52;
    for(let i=0;i<n;i++){
      const t=i*2/n-1,t1=(i+1)*2/n-1;
      for(let j=0;j<6;j++){
        const a=point(t,j/6),b=point(t1,j/6),c=point(t,(j+1)/6),d=point(t1,(j+1)/6);
        pos.push(...a,...b,...d,...d,...c,...a);
        tile.set(i%2===0?0xd97916:0xe59020);
        for(let m=0;m<6;m++)colors.push(tile.r,tile.g,tile.b);
        if(i%2===0)k.rod(a,c,.056,0xfcad31);
        if(i===0)k.rod(a,c,.19,gold);
      }
      const a=point(t,0),b=point(t1,0);
      k.rod(a,b,.14,gold);
      k.rod([a[0],a[1]-.29,a[2]],[b[0],b[1]-.29,b[2]],.19,dark);
    }
    const a=point(-1,0),b=side(f,-r-.45,a[1]+.85,r+.45);
    k.rod(a,b,.15,gold);
    k.ball(b,[.19,.22,.19],gold);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  mesh(k.group,geo,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}));
}

export function yellowCrane(k) {
  const {box,rod,post,ball,sign}=k;
  for(let i=0;i<4;i++)box([0,i*.36+.18,0],[38-i,.36,38-i],stone);
  for(let tier=0;tier<5;tier++) {
    const y=tier*8.3+1.44,r=13.7-tier*1.15,wall=r-2.45;
    box([0,y+4.2,0],[2*wall,8.6,2*wall],0x712c1c);
    box([0,y+.1,0],[2*r+.7,.41,2*r+.7],stone);
    box([0,y-.4,0],[2*r+.72,.55,2*r+.72],jade);
    box([0,y+5.55,0],[2*r-.1,.66,2*r-.1],lacquer);
    box([0,y+5.9,0],[2*r+.8,.24,2*r+.8],gold);
    for(let i=0;i<4;i++) {
      const v=(x,h,z)=>side(i,x,y+h,z);
      const plank=(p,d,c)=>box(p,d,c,i*pi/2);
      const count=tier>=3?5:7;
      for(let j=0;j<=count;j++){
        const x=(2*j/count-1)*(r-.7);
        post(v(x,2.9,r-.7),.29,5.6,lacquer);
        post(v(x,4.92,r-.7),.36,.24,gold);
        post(v(x,.52,r-.7),.37,.5,stone);
        for(let g=0;g<3;g++)plank(v(x,5.3+g*.34,r-.25+g*.37),[1.1+g*.46,.29,1.3+g*.42],g===1?gold:jade);
        if(j===count)continue;
        const mid=(2*(j+.5)/count-1)*wall,step=2*wall/count;
        plank(v(mid,2.85,wall+.04),[step*.87,4.1,.2],0x263137);
        for(let n=-2;n<=2;n++)plank(v(mid+n*step*.16,2.85,wall+.17),[.075,4.25,.1],lacquer);
        for(const h of [1.5,3.5,4.5])plank(v(mid,h,wall+.16),[step,.12,.1],0xcd773a);
      }
      for(let j=-12;j<=12;j++)post(v(j*r/12,.83,r),.083,1.27,j%4?lacquer:stone);
      for(const h of [.51,1.02,1.38])rod(v(-r,h,r),v(r,h,r),.084,h===1.38?gold:lacquer);
      if(tier===4)sign("黄鹤楼",v(0,3.63,r+.27),6.5,2.34,i*pi/2,"#1c3039","#ffd773");
    }
    eaves(k,y+6.02,r+3.55,tier===4?.86:r-1.9,tier===4?7.26:2.62);
  }
  post([0,50.7,0],.15,6,gold);
  for(let i=0;i<6;i++)ball([0,48.65+i*.62,0],[1.18-i*.16,.42,1.18-i*.16],gold);
  ball([0,53.4,0],[.35,.5,.35],gold);
}

export function theatre(k) {
  const {post,rod,sign,group}=k;
  post([0,6,0],51,12,0x313439,true);
  const shape=new T.LatheGeometry(Array.from({length:20},(_,i)=>{
    const u=i/19;
    return new T.Vector2(50+6*Math.sin(u*pi),7+40*u);
  }),128);
  mesh(group,shape,new T.MeshStandardMaterial({color:0x972617,roughness:.36,metalness:.44,side:T.DoubleSide}));
  post([0,47,0],50,1,0x5b4841,true);
  post([0,47.6,0],39,.5,0x9d9992,true);
  for(let i=0;i<144;i++){
    const theta=tau*i/144;
    const pos=(r,y,a=theta)=>[r*Math.sin(a),y,r*Math.cos(a)];
    for(let n=0;n<12;n++){
      const p=(j,a)=>pos(50.6+6*Math.sin(j/12*pi),7+j*3.33,a);
      rod(p(n,theta),p(n+1,theta),.29,0xe14b24);
      rod(p(n,theta),p(n+1,theta+tau/144),.11,0xf29c55);
      if(i%2===0)rod(p(n,theta),p(n,theta+tau/72),.09,0xed672d);
    }
    if(i%2===0)post(pos(51.3,3.8),.29,7.6,0xce9557);
  }
  for(let i=0;i<4;i++){
    const a=i*pi/2;
    sign("汉 秀",[57.6*Math.sin(a),26,57.6*Math.cos(a)],17,6.5,a,"#972017","#ffe2a1");
  }
}

export function galaxy(k) {
  const {post,rod,sign,group}=k;
  const alloy=new T.MeshStandardMaterial({color:0xe0e4e1,metalness:.82,roughness:.19,envMapIntensity:1.6,side:T.DoubleSide});
  const glass=new T.MeshStandardMaterial({color:0x4e8d93,metalness:.52,roughness:.27});
  post([0,.33,0],55,.66,0x98928a,true);
  post([0,.83,0],49,1.08,0xd8d1bd,true);
  const dome=mesh(group,new T.SphereGeometry(1,72,24,0,tau,0,pi/2),glass);
  dome.position.y=1;dome.scale.set(30,7.7,30);
  for(let i=0;i<64;i++){
    const a=tau*i/64;
    const p=t=>[30.1*Math.sin(t)*Math.sin(a),1.2+7.7*Math.cos(t),30.1*Math.sin(t)*Math.cos(a)];
    for(let j=0;j<10;j++)rod(p(j*pi/20),p((j+1)*pi/20),.09,0xdee4df);
  }
  // Approximation of Optics Valley's twisting stainless-steel Star River canopy.
  for(const side of [-1,1]){
    const pts=[];
    for(let i=0;i<220;i++){
      const a=tau*i/220;
      const r=42+side*4.7*Math.cos(a*1.5);
      pts.push(vec([Math.cos(a)*r,12.4+6.7*Math.sin(a*3+.43)+side*4.1*Math.sin(a*1.5),Math.sin(a)*r]));
    }
    if(side<0)pts.reverse();
    const curve=new T.CatmullRomCurve3(pts);
    mesh(group,new T.TubeGeometry(curve,260,.66,10,false),alloy);
  }
  const ribbon=[];
  const edge=(a,sign)=>{
    const r=42+sign*4.7*Math.cos(a*1.5);
    return [Math.cos(a)*r,12.4+6.7*Math.sin(a*3+.43)+sign*4.1*Math.sin(a*1.5),Math.sin(a)*r];
  };
  for(let i=0;i<240;i++){
    const a=tau*i/240,b=tau*(i+1)/240,p=edge(a,-1),q=edge(a,1),r=edge(b,1),s=edge(b,-1);
    ribbon.push(...p,...q,...r,...p,...r,...s);
    rod(p,q,.085,0xd5d9d8);
    if(i%20===0) {
      const m=vec(p).lerp(vec(q),.5);
      rod([p[0],.8,p[2]],m.toArray(),.32,0x9d9e9c);
      rod([q[0],.8,q[2]],m.toArray(),.32,0xb9bdbb);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(ribbon,3));g.computeVertexNormals();
  mesh(group,g,alloy);
  for(const a of [0,pi/2,pi,pi*1.5])sign("光 谷 广 场",[53*Math.sin(a),2.45,53*Math.cos(a)],14,2.65,a,"#343e40","#e9d9ae");
}

export function mall(k,w) {
  const {box,sign}=k;
  const top=w.landmark.top;
  const yaw=-pi/2+.105;
  for(const [x,z] of [[-39,12],[-43.2,52],[-27,-115]]){
    const label=z===12?"光 谷 天 地":z<0?"光 谷 天 地":"关 山 大 道";
    box([x,top-4,z],[18.7,5.5,.74],0x372d25,yaw);
    sign(label,[x-.42,top-4,z+.045],18.4,5.08,yaw,"#493029","#ffe9bc");
    for(let i=-10;i<=10;i++){
      box([x+i*.08,top-11,z+i*.81],[.12,6.3,.39],0xce9961,yaw);
    }
  }
}
