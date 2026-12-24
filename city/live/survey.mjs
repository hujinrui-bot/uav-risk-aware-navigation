// Single external layout, not another draw from the procedural block generator.
// Origins are local offsets from the OSM site frame, not GPS flight commands.
import wuhan from "../../docs/city/wuhan.json" with {type:"json"};
import sample from "../../docs/city/lanes.json" with {type:"json"};
import {random,bounds,contains,clamp} from "../world.mjs";
import {atGround,box,tree,valid,objectDistance} from "./scene.mjs";
import {createState} from "./dynamics.mjs";
import {districtSession} from "./districts.mjs";
import {withAlleys,alleyRoute} from "./alleys.mjs";

export const cellSize=.36;
export const starts=[
  {name:"穿过主巷",from:[-92,-15],to:[90,-3]},
  {name:"沿街转入支巷",from:[86,-2.1],to:[-90,27]},
  {name:"跨区绕行",from:[-92,23],to:[88,28]},
  {name:"巷口折返",from:[87,29],to:[-87,-12]}
];

function edge2(a,b,x,z){
  const u=x-a[0],v=z-a[1],dx=b[0]-a[0],dz=b[1]-a[1];
  const t=clamp((u*dx+v*dz)/(dx*dx+dz*dz||1));
  return (u-t*dx)**2+(v-t*dz)**2;
}

// Cover the cells whose centre is inside or within half the cell diagonal
// of a polygon edge. Hence no corner is missed and the outer cover grows
// by at most a full diagonal. Merge equal runs to limit range-query cost.
function cover(w,b){
  const rings=b.rings;
  const edges=rings.flatMap(r=>r.map((p,i)=>[p,r[(i+1)%r.length]]));
  const step=cellSize,extras=step*step/2+1e-10;
  const occupied=(x,z)=>contains(rings,x,z)||edges.some(([a,c])=>edge2(a,c,x,z)<=extras);
  const x0=Math.floor(b.x0/step)-1,x1=Math.ceil(b.x1/step)+1;
  const z0=Math.floor(b.z0/step)-1,z1=Math.ceil(b.z1/step)+1;
  const rects=[];
  let active=new Map();
  for(let j=z0;j<=z1;j++){
    const next=new Map();
    let first=null;
    for(let i=x0;i<=x1+1;i++){
      if(i<=x1&&occupied((i+.5)*step,(j+.5)*step)){
        if(first===null)first=i;
      }else if(first!==null){
        const key=first+"/"+i;
        let r=active.get(key);
        if(!r){r={x0:first,x1:i,z0:j};rects.push(r)}
        r.z1=j+1;next.set(key,r);first=null;
      }
    }
    active=next;
  }
  return rects.map(r=>{
    const o=box(w,"building",(r.x0+r.x1)*step/2,(r.z0+r.z1)*step/2,
      (r.x1-r.x0)*step,(r.z1-r.z0)*step,b.top+.5,-.5);
    o.footprint=b.id;
    return o;
  });
}

function features(w){
  const source=wuhan.sites.find(s=>s.id==="tower");
  const [u,v]=w.center,c=Math.cos(w.angle),d=Math.sin(w.angle);
  const transform=([a,b])=>[(a-u)*c+(b-v)*d,(b-v)*c-(a-u)*d];
  const rng=random(w.seed);
  for(const [height,,...sourceRings] of source.buildings){
    if(sourceRings[0].length<3)continue;
    const rings=sourceRings.map(r=>r.map(transform));
    const rect=bounds(rings[0]);
    if(rect.x0>100||rect.x1< -100||rect.z0>60||rect.z1< -60)continue;
    const rx=(rect.x1-rect.x0)/2,rz=(rect.z1-rect.z0)/2;
    if(rx<.2||rz<.2)continue;
    const top=height>7.8?height:(3+Math.floor(rng()*4))*3.55+.35;
    const plot={...rect,rx,rz,y:(top-.5)/2,ry:(top+.5)/2,top,kind:"building",
      id:w.buildings.length,rings,source:sourceRings,variant:rng(),rowHouse:true,flat:true,
      design:Math.floor(rng()*4)};
    plot.boxes=cover(w,plot);
    w.buildings.push(plot);
  }
  for(const [kind,,bridge,,points] of source.streets){
    if(bridge)continue;
    const path=points.map(transform);
    const b=bounds(path);
    if(b.x0>130||b.x1< -130||b.z0>87||b.z1< -87)continue;
    w.lines.push({kind,path,width:kind==="minor"?4.5:3.1});
  }
}

function decorate(w){
  const rng=random(w.seed+77);
  const endpoints=starts.flatMap(t=>[t.to,t.from]);
  const clear=(x,z,r)=>{
    if(w.solids.some(o=>objectDistance(o,x,2.5,z)<r))return false;
    return endpoints.every(([u,v])=>Math.hypot(x-u,z-v)>r+2.2);
  };
  const corridors=[];
  for(const [x,z,u,v,kind] of [[-22,0,19,0,"drone"],[67,8,67,37,"pedestrian"],
      [-86,6,-86,42,"pedestrian"],[33,-16,74,-16,"drone"],[-72,-42,-35,-42,"pedestrian"],
      [6,-46,6,-17,"pedestrian"],[80,13,80,35,"drone"]]){
    const dist=Math.hypot(u-x,v-z),a=[x,z],b=[u,v];
    if(w.solids.some(o=>Math.hypot(o.rx,o.rz)+1.35>Math.sqrt(edge2(a,b,o.x,o.z))&&
        Math.abs(o.x-(x+u)/2)<Math.abs(u-x)/2+o.rx+1.31&&
        Math.abs(o.z-(z+v)/2)<Math.abs(v-z)/2+o.rz+1.31))continue;
    corridors.push([a,b]);
    const person=kind==="pedestrian";
    w.movers.push({kind,id:w.movers.length,type:"box",a,b,omega:2*(person?1.7:5.1)/dist,
      phase:rng()*Math.PI*2,lift:person?1.21:3.3,rx:person?.82:.79,rz:person?.82:.79,ry:person?1.235:.46});
  }
  const available=(x,z,r)=>clear(x,z,r)&&corridors.every(([a,b])=>edge2(a,b,x,z)>(r+1.4)**2)&&
    w.lines.every(l=>l.path.every((q,i)=>!i||edge2(l.path[i-1],q,x,z)>(l.width/2+r*.42)**2));
  // Only populate open areas, without substituting new buildings for gaps
  // in the source coverage. All objects below are synthetic.
  for(let j=0;j<420&&w.trees.length<35;j++){
    const x=rng()*184-92,z=rng()*108-54;
    if(!available(x,z,4.6)||w.trees.some(o=>Math.hypot(x-o.x,z-o.z)<7.4))continue;
    tree(w,x,z,6.2+rng()*3.1,Math.floor(rng()*1e7));
  }
  for(const l of w.lines)for(let i=1;i<l.path.length;i++){
    const [x,z]=l.path[i-1],[u,v]=l.path[i],d=Math.hypot(x-u,z-v);
    for(let k=6;k<d;k+=16){
      const a=x+(u-x)*k/d-(v-z)*(l.width/2+.65)/d;
      const b=z+(v-z)*k/d+(u-x)*(l.width/2+.65)/d;
      if(Math.abs(a)>97||Math.abs(b)>57||!available(a,b,1.1))continue;
      box(w,"lantern",a,b,.31,.31,4.61);
      box(w,"fixture",a,b,.68,.68,.88,4.32);
    }
  }
}

export function survey(){
  const angle=sample.yaw+Math.PI/2;
  const center=[sample.center[0]-27.75*Math.cos(sample.yaw),sample.center[1]-27.75*Math.sin(sample.yaw)];
  const w={id:"lanes",name:"蛇山北麓",siteId:"tower",area:"地图街巷",profile:"survey",seed:80501,level:3,
    kind:"street",phase:.42,angle,center,trees:[],roads:[],lines:[],cars:[],buildings:[],solids:[],
    movers:[],cells:new Map(),spatial:{stamp:0},scan:{},search:[]};
  features(w);decorate(w);
  return w;
}

export function streetFlight(w,index,mode,actor,cap=11,continuous=false,seed=1024,record=true){
  if(w.profile!=="survey"||!starts[index])throw Error("未找到地图任务");
  const {from,to,name}=starts[index];
  const p=atGround(w,...from),g=atGround(w,...to);
  if(!valid(w,p,0)||!valid(w,g,0))throw Error("地图起终点被占用："+name);
  const run=districtSession(w,mode,actor,cap,seed,continuous,record);
  Object.assign(run.s,createState(w,p,g,cap,seed));
  run.trail=[p.slice()];
  run.targets=[{time:0,p:g.slice(),number:1,source:"map"}];
  run.events=[];
  run.event("任务开始",{goal:g,start:p,seed,mode,cap,model:run.model(),index,name,profile:w.profile});
  run.randomGoal=()=>{
    for(let j=0;j<64;j++){
      const x=run.rng()*192-96,z=run.rng()*112-56;
      const p=atGround(w,x,z);
      if(!valid(w,p,run.s.time,1.19)||Math.hypot(x-run.s.p[0],z-run.s.p[2])<72)continue;
      if(Math.hypot(x-run.s.goal[0],z-run.s.goal[2])<14||!alleyRoute(w,run.s.p,p).length)continue;
      return run.setGoal(x,z,"random");
    }
    run.event("未找到可用新目标");
    return false;
  };
  return withAlleys(run);
}
