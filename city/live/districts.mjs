// Task-oriented synthetic near field. The original 41xxx, 51xxx and 61xxx
// protocols never import this file. Each layout is a pure function of its ID.
import {zones,scene,box,tree,ground,valid,objectDistance,sampleGoal} from "./scene.mjs";
import {random,distance,norm} from "../world.mjs";
import {session} from "./session.mjs";
import parcels from "../../docs/city/lanes.json" with {type:"json"};

export const venues={
  tower:["蛇山林地","倒木与林隙","山岩与林脊","疏林坡地"],
  han:["楚河汉街","滨水集市","沿河长廊","临街码头"],
  plaza:["光谷广场","环岛分流","多向路口","公交枢纽"],
  tiandi:["光谷天地","街巷绕行","连桥商区","街角广场"],
  lanes:["武昌街坊","连廊里巷","天井与院落","楼间穿行"]
};
export const initialSeed=id=>80001+Object.keys(venues).indexOf(id)*100;
const pi=Math.PI;
const range=(rng,a,b)=>a+(b-a)*rng();
function shell(id,seed,rng) {
  const zone=id==="lanes"?{name:venues.lanes[0],kind:"street",siteId:"tower",angle:parcels.yaw,center:parcels.center}:zones[id];
  return {...zone,id,seed,level:3,profile:"district",phase:2*pi*rng(),trees:[],roads:[],cars:[],
    buildings:[],solids:[],movers:[],cells:new Map(),spatial:{stamp:0},scan:{},search:[]};
}
function road(w,x,z,width,depth,walk=false){
  w.roads.push({x,z,rx:width/2,rz:depth/2,walk});
}
function facade(w,rng,a,b,c,d,height,design){
  const o=box(w,"building",(a+b)/2,(c+d)/2,b-a,d-c,height+.5,-.5);
  o.variant=rng();o.design=design;
  w.buildings.push(o);
}
function pole(w,kind,x,z,radius,height){
  const lo=ground(w,x,z)-.12;
  const o=box(w,kind,x,z,radius*2,radius*2,height+.12,lo);
  // The capsule's axial span covers the navigable height for the pavilion.
  if(kind==="atrium"){
    const dy=height+.12;
    Object.assign(o,{type:"limb",a:[x,lo,z],b:[x,lo+dy,z],dx:0,dy,dz:0,l2:dy*dy,
      ry:dy*.5+radius,r:radius,top:lo+dy});
  }
  return o;
}
function lamp(w,x,z){
  pole(w,"lantern",x,z,.154,4.5);
  box(w,"fixture",x,z,.68,.68,.88,ground(w,x,z)+4.28);
}
function park(w,x,z){
  const o=box(w,"car",x,z,4.65,2.08,1.94);
  w.cars.push(o);
}
function actor(w,rng,kind,a,b,speed) {
  const car=kind==="traffic",person=kind==="pedestrian";
  const along=a[1]===b[1],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const lift=person?1.21:car?1.51:3.3;
  const rx=person?.82:car?(along?2.45:1.18):.79;
  const rz=person?.82:car?(along?1.18:2.45):.79;
  w.movers.push({id:w.movers.length,kind,type:"box",a,b,omega:2*speed/len,
    phase:rng()*2*pi,lift,rx,rz,ry:person?1.235:car?1.56:.46});
}
function seedTree(w,rng,x,z,h=8){
  tree(w,x,z,h,Math.floor(1e7*rng()));
}
function exposed(w,x,z,rx,rz){
  if(Math.abs(x)>96-rx||Math.abs(z)>56-rz)return false;
  if(Math.hypot(Math.abs(x)-89,z)<9)return false;
  if(w.trees.some(t=>Math.abs(t.x-x)<rx+1&&Math.abs(t.z-z)<rz+1))return false;
  if(w.solids.some(o=>o.kind!=="tree"&&Math.abs(o.x-x)<rx+o.rx+.67&&Math.abs(o.z-z)<rz+o.rz+.67))return false;
  return w.movers.every(m=>Math.abs(x-m.a[0])>m.rx+rx+1.3);
}

function forest(seed,rng){
  const w=scene("tower",seed,3,"benchmark");
  const variant=seed%3;
  // Uneven stands, not a second decorative layer. Reserve the crossing lanes.
  const wanted=[257,231,189][variant];
  for(let tries=0;tries<2100&&w.trees.length<wanted;tries++){
    const x=range(rng,-96,96),z=range(rng,-56,56);
    const groove=5*Math.sin(x*.1+variant*1.7);
    if(Math.abs(z-groove)<1.8||Math.hypot(Math.abs(x)-89,z)<8)continue;
    const h=range(rng,5.3,15.5);
    if([-31,0,31].some(lane=>Math.abs(x-lane)<.424*h+1.33))continue;
    if(w.trees.some(t=>Math.hypot(t.x-x,t.z-z)<2.26+.126*(t.h+h)))continue;
    if(variant===1&&Math.cos(z*.15+x*.045)<-.49)continue;
    if(variant===2&&Math.abs(z-12*Math.sin(x*.045))<6)continue;
    seedTree(w,rng,x,z,h);
  }
  // The rock clusters comprise overlapping conservative boxes. Slopes,
  // bark and debris within those envelopes are drawn in the renderer.
  for(let i=0;i<(variant===1?30:17);i++){
    const x=range(rng,-92,92),z=range(rng,-53,53);
    if(!exposed(w,x,z,2.2,1.68))continue;
    const h=range(rng,.87,4.55);
    const o=box(w,"boulder",x,z,range(rng,2.5,4.1),range(rng,1.8,3.2),h);
    o.variant=rng();
    for(const sign of [-1,1]){
      const dx=sign*o.rx*.87;
      const small=box(w,"boulder",x+dx,z+range(rng,-.55,.55),1.45,1.74,h*.55);
      small.variant=rng();
    }
  }
  for(let i=0;i<45;i++){
    const x=range(rng,-92,92),z=range(rng,-51,51);
    const horizontal=rng()<.5,span=range(rng,4,7.8);
    const dx=horizontal?span:.8,dz=horizontal?.8:span;
    if(!exposed(w,x,z,dx*.53,dz*.53))continue;
    const foot=ground(w,x,z);
    const lean=range(rng,.1,4.15);
    // Short envelopes for a tilted trunk. Keep virtual range scans sensitive
    // to the full length, unlike treating a horizontal log as a vertical pole.
    const p=t=>[x+(horizontal?span*(t-.5):0),foot+.26+t*lean,z+(horizontal?0:span*(t-.5))];
    const parts=Math.ceil(span/.82);
    for(let j=0;j<parts;j++){
      const a=p(j/parts),b=p((j+1)/parts);
      const o=box(w,"log",(a[0]+b[0])/2,(a[2]+b[2])/2,b[0]-a[0]+.57,b[2]-a[2]+.57,b[1]-a[1]+.58,a[1]-.29);
      if(j===0)o.ends=[p(0),p(1)];
    }
  }
  for(let i=0;i<30;i++){
    const x=range(rng,-92,92),z=range(rng,-51,51);
    if(exposed(w,x,z,1,1))box(w,"stump",x,z,1.7,1.86,range(rng,.78,1.52));
  }
  return w;
}

export const bank=(w,x)=>-33.5+3.3*Math.sin(.054*x+w.phase)+1.4*Math.sin(.13*x+.7*w.phase);
function han(w,rng,variant){
  w.river=true;
  road(w,0,0,224,12,true);
  const cuts=[-98,-61+range(rng,-4,4),-14+range(rng,-2,2),33+range(rng,-4,4),74+range(rng,-3,3),98];
  for(let i=0;i<5;i++){
    const a=cuts[i]+5,b=cuts[i+1]-5;
    const front=range(rng,6,10)+((i+variant)%3===0?4:0);
    const back=26+range(rng,-2,4);
    const split=.55*a+.45*b;
    const design=(i+variant)%3;
    if(i<4){
      facade(w,rng,a,split-.31,front,back,range(rng,11,21),design);
      facade(w,rng,split+.31,b,front+1.8,back+1.6,range(rng,14,25),design===1?0:1);
    }else facade(w,rng,a,b,front,back,13.7,0);
    if((i+variant)%4!==3)facade(w,rng,a+2,b-1,41+rng()*3,58,range(rng,16,36),2);
    if((i+variant)%3!==0){
      const lo=-22+range(rng,-1,2),hi=-(5.2+rng()*2.4);
      facade(w,rng,a+1,b-1,lo,hi,range(rng,8,15),design===0?1:0);
    }else if(b-a>16){
      box(w,"kiosk",a+5,-11,6.1,4.9,4.28);
      seedTree(w,rng,b-6,-13,9.2);
      box(w,"awning",b-3,-18,4.55,3.8,3.39);
    }
    if(i<4){
      lamp(w,a+1,4.55);
      seedTree(w,rng,b-2.5,front-1.2,range(rng,6.55,9.13));
      box(w,"planter",b-7.4,4.52,4.9,1.08,.92);
      if(i%2===0)box(w,"directory",a+5,4.1,1.15,.66,3.28);
    }
    if(i>0)road(w,cuts[i],11,8,77,true);
    if(i!==2&&i!==4)seedTree(w,rng,b-3,32,range(rng,6,9));
  }
  for(let i=-99;i<100;i+=2){
    const z=bank(w,i)+.45;
    const o=box(w,"rail",i,z,2,.46,1.26,-.04);
    o.ends=[[i-1,bank(w,i-1)+.45],[i+1,bank(w,i+1)+.45]];
  }
  for(let i=-89;i<93;i+=18){
    const z=bank(w,i)+2.1;
    if(cuts.some(c=>Math.abs(i-c)<7.5))continue;
    if(Math.abs(i)>66||rng()<.48)lamp(w,i,z);
    else seedTree(w,rng,i,z,range(rng,5.7,8));
    box(w,"bench",i+2.8,z,2.3,.75,1.04);
  }
  for(let i=1;i<=4;i++){
    const x=cuts[i];
    actor(w,rng,"pedestrian",[x-1.2,bank(w,x)+2.7],[x-1.2,32],1.45+rng()*.6);
    if(i%2)actor(w,rng,"pedestrian",[x+1.28,-20],[x+1.28,15],1.66);
    if((i+variant)%3===1)box(w,"arch",x,22,7.8,1.78,1.48,4.72);
  }
  actor(w,rng,"drone",[-89,-46],[89,-46],6.4);
  actor(w,rng,"traffic",[-81,37.6],[81,37.6],5.35);
  for(let i=0;i<3;i++){
    const x=-69+i*68+rng()*9,z=bank(w,x)-6;
    box(w,"pier",x,z,7,9,.5,-.18);
    for(const sign of [-1,1])pole(w,"bollard",x+sign*3.25,z-4.22,.16,1.4);
  }
}

function plaza(w,rng,variant){
  w.center=[0,0];
  const radius=22+variant*1.3;
  w.island={x:0,z:0,r:radius,outer:radius+11};
  road(w,0,0,235,23);
  road(w,0,0,21,128);
  for(const side of [-1,1])for(const sign of [-1,1]){
    const add=(x,z,rx,rz,h,style)=>facade(w,rng,x*sign-rx,x*sign+rx,z*side-rz,z*side+rz,h,style);
    const h=range(rng,26,58);
    add(83,37,13.4,16.2,h,2);
    add(54+range(rng,-2.1,2.1),45,9.5,11.5,range(rng,11,26),(side+variant+2)%3);
    if(variant!==(side===1?1:2))add(25,50,8.5,8.3,range(rng,20,44),1);
    if(sign===side)box(w,"shelter",80*sign,15.85*side,11.4,2.88,3.94);
    else park(w,81*sign,13.57*side);
    for(let i=0;i<4;i++){
      const x=sign*(38+i*6.45),z=side*(16+(i===0?6:0));
      if(i===1)lamp(w,x,z);
      else seedTree(w,rng,x,z,range(rng,6.6,11.4));
    }
    if(variant===2||sign>0)box(w,"directory",sign*61,side*20.1,.75,2.4,5.8);
    for(let k=0;k<3;k++)lamp(w,sign*12,side*(35+k*11));
    lamp(w,sign*92,side*16.5);
    if(variant===1||side!==sign)box(w,"planter",sign*32,side*27,6.5,1.9,1.4);
  }
  pole(w,"atrium",0,0,15.55,8.1);
  for(let j=0;j<12;j++){
    const a=j*pi/6;
    pole(w,"column",Math.sin(a)*(radius-.91),Math.cos(a)*(radius-.91),.32,12.45);
    if(j%3!==0)seedTree(w,rng,Math.sin(a)*18.5,Math.cos(a)*18.5,6.4);
  }
  for(const sign of [-1,1]){
    const x=sign*(variant===2?63:64);
    actor(w,rng,"traffic",[x,-24],[x,24],6.83);
    actor(w,rng,"traffic",[sign*42,sign*5],[sign*58,sign*5],5.1);
    actor(w,rng,"drone",[sign*28,-28],[sign*28,28],6.31);
  }
  if(variant>0){
    for(const x of [-35,35])for(const z of [-7.1,7.1])box(w,"divider",x,z,6.3,.87,1.37);
  }
}

function tiandi(w,rng,variant){
  const shift=range(rng,-1.8,1.8);
  road(w,0,0,225,15,true);
  w.gate={x:shift+6,z:0,width:3.3,depth:17.7,height:8.1};
  const cuts=[-102,-63+rng()*5,-23+rng()*4,26+rng()*4,68+rng()*6,102];
  for(let i=0;i<5;i++){
    const a=cuts[i]+5.8,b=cuts[i+1]-5.8;
    const centered=i===2;
    for(const side of [-1,1]){
      const inset=centered?8.52:8+rng()*4;
      const z=side>0?[inset,27+rng()*2]:[-27-rng()*2,-inset];
      const h=(side===1?19:11)+range(rng,1,18);
      if((i+variant+(side>0?1:0))%4===0&&!centered){
        box(w,"kiosk",a+5,side*17,6,5.6,4.48);
        box(w,"awning",b-5,side*22,5.3,4.1,3.47);
        seedTree(w,rng,(a+b)/2,side*13,7.22);
      }else{
        facade(w,rng,a,b,...z,h,(i+variant+(side>0?1:0))%3);
        if(!centered)box(w,"awning",a+6,side*(inset-1.52),6.7,2.86,3.87);
      }
      if(i!==variant)facade(w,rng,a-1,b+1,side===1?43:-59,side===1?59:-43,13+rng()*23,2);
      const x=side>0?a+2.3:b-2.2;
      seedTree(w,rng,x,side*5.8,range(rng,6.15,9.7));
      if(i!==2)lamp(w,x+side*6.3,side*5.98);
      if(centered)box(w,"directory",side===1?13:-9,side*5.37,1.6,.75,4.2);
      if(i===3||i===1)box(w,"bench",b-2,side*30.8,3.7,.86,1.05);
    }
    if(i>0)road(w,cuts[i],0,8.2,119,true);
  }
  for(const [i,x] of cuts.slice(1,-1).entries()){
    const z=i%2?17:-16;
    if(variant===1||i%2===0)box(w,"bridge",x,z,11.6,5.6,4.07,5.2);
    if(i===0||i===2)actor(w,rng,"pedestrian",[x+1,-31],[x+1,30],1.63);
    else actor(w,rng,"drone",[x,-29],[x,28],5.87);
  }
  for(const sign of [-1,1]){
    road(w,0,sign*36,212,7.7);
    actor(w,rng,"traffic",[-91,sign*36],[91,sign*36],6+rng()*2);
    box(w,"shelter",sign*39,sign*40.9,9.5,2.36,3.95);
    park(w,-sign*27,sign*40.5);
    for(const x of [-86,-55,-12,18,56,84]){
      if(x===-12&&sign===1)continue;
      seedTree(w,rng,x,sign*31.37,7.12+rng()*2.22);
    }
  }
  if(variant!==2)box(w,"kiosk",-37,1.88,5.4,5.7,4.17);
  if(variant!==0)box(w,"kiosk",46,-1.68,5.1,5.5,4.17);
}

// Compact mixed-height housing. Building envelopes borrow measured local
// dimensions, not positions. Ground-floor portals have independent lintels.
function lanes(w,rng,variant){
  w.passages=[];
  road(w,0,0,216,7,true);
  const columns=9,spacing=19.65;
  const depths=Array.from({length:8},(_,j)=>(j-3.5)*14);
  const sample=(x,z)=>{
    const near=parcels.parcels.filter(p=>Math.abs(x-p[0])<27&&Math.abs(z-p[1])<24);
    const pool=near.length>1?near:parcels.parcels;
    return pool[Math.floor(rng()*pool.length)];
  };
  for(let i=0;i<columns;i++){
    const x=(i-4)*spacing;
    const cut=[1,-1,0,1,-1,0,-1,1,0][(i+variant*2)%columns];
    const gateZ=cut*14,span=6.6+2.3*rng(),lintel=5.25+.68*rng();
    const design=Math.floor(rng()*4);
    const through=i%2===0||variant===0;
    const gx=x+range(rng,-.48,.48);
    const gw=range(rng,10.6,12.5);
    const archHeight=9+3.1*Math.floor(rng()*4);
    if(through){
      const portal=box(w,"portal",gx,gateZ,gw,span+.12,archHeight-lintel,lintel);
      portal.design=design;portal.variant=rng();
      w.passages.push({x:gx,z:gateZ,y:lintel,span,width:gw});
    }
    for(const [index,z] of depths.entries()){
      const [,,a,b]=sample(x,z);
      const adjacent=Math.abs(z-gateZ)===7;
      const courtyard=((i===2||i===6)&&Math.abs(z)>22&&(index+variant)%3===1)||
        (variant===1&&i%3===1&&z<0&&z>-42);
      if(courtyard&&!adjacent){
        seedTree(w,rng,x-2.3,z-1.9,8.6);
        box(w,"bench",x+2.7,z+1.6,2.8,.81,1.1);
        box(w,"planter",x+2,z-3,3.6,.97,1.06);
        continue;
      }
      const length=adjacent&&through?gw:Math.max(7.8,Math.min(13.1,a+.55));
      const depth=Math.max(7.9,Math.min(12.8,b+.88));
      const u=adjacent&&through?gx:x+range(rng,-.95,.95);
      let left=z-depth*.5,right=z+depth*.5;
      if(adjacent){
        if(z<gateZ){left=z-6.6;right=gateZ-span/2}
        else {left=gateZ+span/2;right=z+6.6}
      }
      if(Math.abs(z)===7&&cut!==0){
        if(z>0)left=0;else right=0;
      }
      const floors=2+Math.floor(rng()*(variant===2?6:4));
      const h=adjacent&&through?archHeight:3.55*floors+.37;
      facade(w,rng,u-length/2,u+length/2,left,right,h,adjacent&&through?design:Math.floor(rng()*4));
      const bld=w.buildings.at(-1);
      bld.rowHouse=true;bld.flat=adjacent&&through||h>16||rng()<.25;
      if(!adjacent&&index%3===0&&rng()<.72){
        const px=u-length*.5-.75;
        if(rng()<.48)lamp(w,px,z);
        else box(w,"planter",u,z+.5*(right-left)+.46,3.5,.82,1.14);
      }
    }
    if(i>0){
      const alley=x-spacing/2;
      road(w,alley,0,5,120,true);
      if(i%2===1)actor(w,rng,"pedestrian",[alley,-48],[alley,48],1.66);
      else if(i!==4)actor(w,rng,"drone",[alley,-48],[alley,48],4.72);
      if(i===4){
        seedTree(w,rng,alley-1.77,-37,7.42);
        seedTree(w,rng,alley+1.27,37,7.72);
      }
    }
  }
  for(const sign of [-1,1])for(const z of [-49,-25,21,45]){
    seedTree(w,rng,sign*95,z,7.1+rng()*3.2);
    if(Math.abs(z)>30)park(w,sign*91,z+4.1);
    else lamp(w,sign*96,z+6);
  }
}

export function district(id,seed=initialSeed(id),closed=false) {
  if(!Number.isSafeInteger(seed)||!venues[id])throw Error("Invalid layout");
  const rng=random(Math.imul(seed+4885,0x9e3779b1)),variant=seed%3;
  const w=id==="tower"?forest(seed,rng):shell(id,seed,rng);
  if(id!=="tower")({han,plaza,tiandi,lanes})[id](w,rng,variant);
  w.profile="district";
  w.area=venues[id][1+variant];
  w.closed=!!(w.gate&&closed);
  if(w.closed){
    const {x,z,width,depth,height}=w.gate;
    w.barrier=box(w,"closure",x,z,width,depth,height,-.21);
  }
  return w;
}

export function districtSession(w,mode,actor,cap=11,seed=1024,continuous=true,log=true){
  const run=session(w,mode,actor,cap,seed,continuous,log),s=run.s;
  run.randomGoal=()=>{
    let p;
    for(let i=0;i<100;i++){
      p=sampleGoal(s.w,run.rng,s.p,75,240,s.time);
      if(distance(s.goal,p)>20)break;
    }
    return run.setGoal(p[0],p[2],"random");
  };
  run.toggleGate=()=>{
    if(!s.w.gate||s.status==="collision")return {ok:false,message:"当前任务不能变更通道"};
    const next=district(s.w.id,s.w.seed,!s.w.closed);
    const o=next.barrier;
    if(o){
      const safe=1.2+norm(s.v)*.22+norm(s.v)**2/(2*s.maxAccel);
      if(objectDistance(o,...s.p)<safe)return {ok:false,message:"无人机距施工区过近，保持通行"};
      if(!valid(next,s.goal))return {ok:false,message:"目标在施工区内，请先改点"};
    }
    s.w=next;s.path=null;s.pathId=null;s.pointer=0;
    run.event(next.closed?"中街封路":"中街恢复通行",{p:s.p.slice(),v:s.v.slice(),gate:next.gate,closed:next.closed});
    const assisted=run.mode==="guard"||run.mode==="geo"||run.mode==="guided";
    return {ok:true,message:(next.closed?"中街已封闭":"中街恢复通行")+(assisted?" · 路线更新":" · 局部感知")};
  };
  return run;
}
