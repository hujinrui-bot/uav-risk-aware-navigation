import {aStar} from "ngraph.path";
import {margin,local,atGround,ground,objectDistance,goalHeight} from "./scene.mjs";
import {distance,clamp,mix3,norm} from "../world.mjs";
import {observe,desired,frameOf,issue,integrate,STRIDE} from "./dynamics.mjs";

const grid=2.5;
const cell=(i,j)=>i+256*j;
const heuristic=(a,b)=>Math.hypot(a.i-b.i,a.j-b.j);
const links=[[1,0],[-1,0],[0,-1],[0,1],[1,1],[1,-1],[-1,-1],[-1,1]];

function visibility(w,a,b,gap) {
  const n=Math.max(1,Math.ceil(distance(a,b)/.56));
  for(let i=1;i<n;i++){
    const p=mix3(a,b,i/n);
    if(margin(w,...p,null,null,null,2)<gap)return false;
  }
  return true;
}
const graphs=new WeakMap();
function gridGraph(w) {
  if(graphs.has(w))return graphs.get(w);
  const nodes=new Map();
  const node=(i,j)=>{
    const id=cell(i,j);
    if(!nodes.has(id)){
      const p=atGround(w,i*grid,j*grid);
      const free=margin(w,...p,null,null,null,3);
      nodes.set(id,{i,j,id,p,free});
    }
    return nodes.get(id);
  };
  function forEachLinkedNode(id,visit) {
    const a=nodes.get(id);
    if(!a.edges){
      a.edges=[];
      for(const [x,z] of links){
        const b=node(a.i+x,a.j+z);
        if(b.free<.83||!visibility(w,a.p,b.p,.62))continue;
        a.edges.push(b);
      }
    }
    for(const b of a.edges)visit(b);
  }
  const search=aStar({getNode:id=>nodes.get(id),forEachLinkedNode},{
    heuristic,distance:(a,b)=>heuristic(a,b)*(1+.57/Math.max(.5,a.free))
  });
  function entry(p) {
    const x=Math.round(p[0]/grid),z=Math.round(p[2]/grid);
    let best=null,cost=Infinity;
    for(let r=0;r<=5;r++) {
      for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
        if(Math.max(Math.abs(i),Math.abs(j))!==r)continue;
        const n=node(x+i,z+j);
        if(n.free<.83)continue;
        const d=distance(p,n.p);
        if(d<cost&&visibility(w,p,n.p,.27)){cost=d;best=n}
      }
      if(best&&r>=1)break;
    }
    return best;
  }
  const graph={entry,search};
  graphs.set(w,graph);
  return graph;
}

// A map-assisted heading hint, not a sequence of flight commands. Replan on
// goal change or lack of progress. Dynamic objects never enter this cache.
export function guideRoute(w,origin,goal) {
  const graph=gridGraph(w);
  if(visibility(w,origin,goal,1.28))return [origin.slice(),goal.slice()];
  const a=graph.entry(origin),b=graph.entry(goal);
  if(!a||!b)return [];
  const route=graph.search.find(a.id,b.id);
  if(!route.length)return [];
  const points=[origin.slice(),...route.slice().reverse().map(n=>n.p),goal.slice()];
  return points;
}

function waypoint(s) {
  if(s.pathId!==s.goalId||!s.path?.length||s.time-(s.plannedAt||0)>4.8&&s.idle>.65){
    s.path=guideRoute(s.w,s.p,s.goal);
    s.pathId=s.goalId;
    s.pointer=0;s.plannedAt=s.time;
  }
  const path=s.path;
  if(!path.length)return null;
  let i=s.pointer;
  for(let j=i+1;j<Math.min(path.length,i+10);j++){
    if(distance(path[j],s.p)<distance(path[i],s.p))i=j;
  }
  s.pointer=i;
  const look=clamp(7+norm(s.v)*.85,7,16);
  let j=Math.min(path.length-1,i+1);
  const relaxed=clamp(s.free-.12,.23,.83);
  for(let k=j+1;k<Math.min(i+10,path.length);k++){
    const d=distance(path[k],s.p);
    if(d>look&&k<path.length-1)break;
    if(visibility(s.w,s.p,path[k],relaxed))j=k;
  }
  s.turn=1;
  if(j<path.length-1){
    const further=path[Math.min(path.length-1,j+3)];
    const [cx,cz]=frameOf(s,path[j]);
    const dx=further[0]-path[j][0],dz=further[2]-path[j][2];
    s.turn=(cx*dx+cz*dz)/Math.max(.1,Math.hypot(dx,dz));
  }
  return path[j];
}

export function loadActor(net) {
  if(!net||!Array.isArray(net.layers)||net.layers.length!==3||!Number.isInteger(net.seed)||
    !Number.isInteger(net.steps)||net.steps<0||typeof net.noHistory!=="boolean")throw Error("策略元数据不完整");
  let size=72;
  const layers=net.layers.map(({w,b},i)=>{
    if(w.length!==b.length||w.length!==[128,96,3][i]||w.some(row=>row.length!==size||!row.every(Number.isFinite))||!b.every(Number.isFinite))
      throw Error("策略网络结构或数值不正确");
    size=b.length;
    return {w:w.map(row=>Float32Array.from(row)),b:Float32Array.from(b),v:new Float32Array(size)};
  });
  if(size!==3||net.version!=="fpv-4")throw Error("策略版本不兼容");
  function infer(obs){
    if(obs.length!==72||!obs.every(Number.isFinite))throw Error("观测无效");
    let v=obs;
    for(let k=0;k<layers.length;k++){
      const l=layers[k];
      for(let i=0;i<l.v.length;i++){
        const row=l.w[i];
        let a=l.b[i];
        for(let j=0;j<row.length;j++)a+=row[j]*v[j];
        l.v[i]=k===layers.length-1?clamp(a,-1,1):Math.tanh(a);
      }
      v=l.v;
    }
    return [v[0],v[1],v[2]];
  }
  return {infer,version:net.version,seed:net.seed,steps:net.steps,noHistory:!!net.noHistory};
}

export function speedEnvelope(s,goal) {
  const d=distance(s.p,goal),final=distance(goal,s.goal)<.1;
  const remaining=final?Math.max(.1,d-.55):Math.max(.1,d-.4);
  const braking=Math.sqrt(2*s.maxAccel*.71*remaining);
  const corner=final?1:clamp(.69+.35*(s.turn??1),.39,1);
  return Math.min(s.cap,braking,remaining*1.39)*corner;
}

export function policyVelocity(s,goal,action) {
  // Same speed envelope and vertical trim in training and inference.
  const raw=desired(s,action);
  const cap=speedEnvelope(s,goal);
  const h=s.p[1]-ground(s.w,s.p[0],s.p[2]);
  return [raw[0]*cap/s.cap,clamp((goalHeight-h)*1.6+raw[1]*.68,-3.6,3.6),raw[2]*cap/s.cap];
}

function predict(s,cmd,items,steps) {
  const w=s.w;
  let [x,y,z]=s.p,[vx,vy,vz]=s.v;
  let [ax,ay,az]=s.a;
  let free=5;
  // Roll the current measured obstacle velocities forward, never reading future states.
  for(let j=1;j<=steps;j++){
    const dt=.1;
    const a=(cmd[0]-vx)/s.tau,b=(cmd[2]-vz)/s.tau;
    const scale=Math.min(1,s.maxAccel/(Math.hypot(a,b)||1));
    const lag=j===1?.59:.92;
    ax+=(a*scale-ax)*lag;az+=(b*scale-az)*lag;ay+=(clamp((cmd[1]-vy)/.23,-6,6)-ay)*lag;
    x+=(vx+ax*dt/2)*dt;y+=(vy+ay*dt/2)*dt;z+=(vz+az*dt/2)*dt;
    vx+=ax*dt;vy+=ay*dt;vz+=az*dt;
    const d=margin(w,x,y,z,null,null,items,3);
    free=Math.min(free,d);
    for(const o of s.measured)free=Math.min(free,objectDistance(o,x-o.vx*j*dt,y,z-o.vz*j*dt)-.34);
    if(free<.04)return free+j*.001;
  }
  return free;
}

function shield(s,goal,raw) {
  const speed=norm(s.v),limit=speedEnvelope(s,goal);
  const movingThreat=s.measured.some(o=>Math.hypot(o.x-s.p[0],o.z-s.p[2])<12);
  const steps=Math.ceil(clamp(.63+speed/s.maxAccel,movingThreat?1.35:.83,1.75)*10);
  const list=local(s.w,s.p[0],s.p[2],23,s.shieldItems??=[]);
  const [c,b]=frameOf(s,goal);
  const safe=clamp(.32+speed*.064,movingThreat?.69:.4,.99);
  const free=predict(s,raw,list,steps);
  const progress=raw[0]*c+raw[2]*b;
  if(free>=safe&&progress>limit*.23&&Math.abs(raw[1])<2.6)return {cmd:raw,reason:"",free,rawFree:free,safe};
  let best=-Infinity,cmd=[0,0,0],bestFree=-Infinity;
  const up=clamp((goal[1]-s.p[1])*1.7,-2,2);
  for(const scale of [1,.58,.23,0]){
    for(const angle of [0,.31,-.31,.68,-.68,1.23,-1.23,2.3,-2.3]){
      if(!scale&&angle)continue;
      const r=Math.cos(angle),t=Math.sin(angle),v=scale*limit;
      const next=[(c*r-b*t)*v,up,(b*r+c*t)*v];
      const gap=predict(s,next,list,steps);
      const cost=1.2*Math.min(2,gap)+3.1*scale*r-.11*distance(raw,next)
        -18*Math.max(0,safe-gap)-.038*distance(s.v,next);
      if(cost>best){best=cost;cmd=next;bestFree=gap}
    }
  }
  // Arrival braking should not prevent lateral / vertical escape from an
  // approaching actor. Keep the speed cap, motor lag and acceleration limits.
  if(movingThreat&&bestFree<safe){
    const escape=Math.min(s.cap,Math.max(3.8,limit*.74));
    for(const angle of [0,.78,-.78,1.57,-1.57,2.35,-2.35,Math.PI]){
      const r=Math.cos(angle),t=Math.sin(angle);
      for(const vy of [up,3.5,-3.5]){
        const next=[(c*r-b*t)*escape,vy,(b*r+c*t)*escape];
        const gap=predict(s,next,list,steps);
        const cost=1.2*Math.min(2,gap)+1.4*r-.11*distance(raw,next)
          -18*Math.max(0,safe-gap)-.038*distance(s.v,next)-.14*Math.abs(vy-up);
        if(cost>best){best=cost;cmd=next;bestFree=gap}
      }
    }
  }
  const reason=distance(cmd,raw)<1e-6?"":free<safe?"clearance":"progress";
  return {cmd,free:bestFree,rawFree:free,safe,reason};
}

export function decide(s,mode,actor) {
  if(!["geo","guard","guided","ppo","blind","shield"].includes(mode))throw Error("未知策略");
  const guided=mode==="geo"||mode==="guard"||mode==="guided";
  const protectedMode=mode==="geo"||mode==="guard"||mode==="shield";
  if(!guided&&s.path){s.path=null;s.pointer=0;s.pathId=null}
  const goal=guided?waypoint(s):s.goal;
  if(!goal){s.status="unreachable";return null}
  const obs=observe(s,goal,mode==="geo"?false:actor?.noHistory);
  const start=performance.now();
  const action=mode==="geo"?[1,0,0]:actor.infer(obs);
  const elapsed=performance.now()-start;
  const raw=policyVelocity(s,goal,action);
  const pick=protectedMode?shield(s,goal,raw):{cmd:raw,reason:"",free:null};
  if(pick.reason)s.interventions++;
  s.lastAction=action;
  const log={t:s.time,goal:s.goalId,mode,cap:s.cap,waypoint:goal.slice(),action,raw,...pick,
    inferenceMs:mode==="geo"?null:elapsed};
  s.decision=log;
  issue(s,pick.cmd);
  return log;
}

export function advance(s,mode,actor,onDecision) {
  if(s.status!=="flying")return;
  if(s.frame%STRIDE===0||s.ticks===0) {
    const log=decide(s,mode,actor);
    if(!log)return;
    if(onDecision)onDecision(log,s);
  }
  integrate(s);
}
