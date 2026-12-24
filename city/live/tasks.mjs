// Fixed independent task packs. Never sample a test target from the position
// reached by a particular controller; a task is identical across all methods.
import {atGround,margin,valid,ground} from "./scene.mjs";
import {random,distance} from "../world.mjs";
import {createState,retarget,HZ,STRIDE} from "./dynamics.mjs";
import {advance} from "./navigator.mjs";

export const cases=["direct","reverse","cross","tight","encounter"];
export function makeTask(w,name,cap) {
  const id=cases.indexOf(name);
  if(id<0)throw Error(name);
  const seed=w.seed*1447+id*1631+(w.id==="tower"?1:27);
  const rng=random(seed),sign=rng()<.5?-1:1,side=rng()<.5?-1:1;
  const lane=w.roads[0]?.z??0;
  function sample(frame,range,accept=()=>true,tight=false){
    for(let i=0;i<4000;i++){
      const [x0,x1,z0,z1]=range;
      const p=atGround(w,sign*(x0+(x1-x0)*rng()),side*(z0+(z1-z0)*rng())+lane);
      if(!valid(w,p,frame/HZ,tight?.62:1.42))continue;
      if(tight&&margin(w,...p,null)>1.08)continue;
      if(accept(p))return p;
    }
    throw Error("Cannot place goal "+[w.id,w.seed,name,frame]);
  }
  const points=[];
  const add=(frame,p)=>points.push({frame,p});
  let start,encounter;
  if(name==="encounter"){
    // A controlled crossing. Offset one mover's initial phase, never expose
    // its future state to the policy. Sampling uses the original static map.
    const o=w.movers[1],x=o.a[0];
    start=sample(0,[sign*(x-31),sign*(x-25),-3.6,3.6]);
    const goal=sample(0,[sign*(x+37),sign*(x+61),-3.6,3.6]);
    add(0,goal);
    const u=(x-start[0])/(goal[0]-start[0]);
    const z=start[2]+u*(goal[2]-start[2]);
    const t=u*distance(start,goal)/cap+.2+cap/18;
    const fraction=(z-o.a[1])/(o.b[1]-o.a[1]);
    encounter={id:o.id,phase:Math.asin(2*fraction-1)-o.omega*t,t,x,z};
  }else if(name==="reverse"){
    start=sample(0,[-23,-7,-3,3]);
    add(0,sample(0,[68,92,-4,4]));
    add(103,sample(103,[-93,-79,-4,4]));
  }else if(name==="cross"){
    start=sample(0,[-26,-7,-4,4]);
    add(0,sample(0,[68,93,-5,5]));
    add(101,sample(101,[-91,-69,-49,-40]));
    add(229,sample(229,[55,91,41,51]));
    add(347,sample(347,[-92,-44,38,52]));
  }else{
    start=sample(0,[-92,-41,-48,48]);
    add(0,sample(0,[13,92,-51,51],p=>distance(p,start)>=80,name==="tight"));
  }
  return {key:[w.id,w.seed,name,cap].join("."),scene:w.id,map:w.seed,name,cap,seed,start,points,encounter};
}

export function fly(w,task,mode,actor,write=null) {
  const {points,cap,seed,start}=task;
  const mover=task.encounter&&w.movers[task.encounter.id],phase=mover?.phase;
  if(mover)mover.phase=task.encounter.phase;
  const s=createState(w,start,points[0].p,cap,seed);
  let index=1,maxIdle=0,stall=0,away=0,intercept=0,changes=0,behind=0;
  let worstLatency=0,first=0,interventions=0,overrides=0,previous=-1,rawDecisions=0;
  let marker=s.goalId,prevDist=distance(start,s.goal),turn=0,nearTicks=0;
  let peakHeight=0,lowHeight=Infinity;
  const last=points.at(-1);
  const record=(d,state)=>{
    if(marker!==d.goal){
      const delay=state.frame-points[d.goal-1].frame;
      if(delay>=STRIDE)throw Error("Goal missed a control deadline");
      marker=d.goal;
      worstLatency=Math.max(worstLatency,delay);changes++;
    }
    const dist=distance(state.p,state.goal);
    if(dist>prevDist+.025)away++;
    prevDist=dist;
    if(state.measured.length>0)nearTicks++;
    if(d.reason) {
      interventions++;
      if(d.reason==="progress")overrides++;
      if(state.ticks!==previous+1)intercept++;
      previous=state.ticks;
    }
    if(mode!=="geo"&&distance(d.raw,d.cmd)<1e-6)rawDecisions++;
    if(write)write({task:task.key,mode,seed:actor?.seed??0,...d,x:state.p.slice(),v:state.v.slice(),
      obs:Array.from(state.obs),goalPosition:state.goal.slice(),clearance:state.free});
  };
  let invalid=false;
  const block=w.buildings[0]||w.trees[0];
  if(retarget(s,block.x,block.z)||s.goalId!==1)throw Error("Accepted invalid goal");
  while(s.status==="flying"&&s.frame<last.frame+65*HZ){
    if(index<points.length&&s.frame===points[index].frame){
      const g=points[index++].p;
      const [x,,z]=s.v;
      if(x*(g[0]-s.p[0])+z*(g[2]-s.p[2])<0)behind++;
      if(!retarget(s,g[0],g[2])){invalid=true;break}
      prevDist=distance(s.p,s.goal);
    }
    advance(s,mode,actor,record);
    if(s.idle>1.5)stall++;
    const h=s.p[1]-ground(w,s.p[0],s.p[2]);
    peakHeight=Math.max(h,peakHeight);lowHeight=Math.min(lowHeight,h);
    maxIdle=Math.max(maxIdle,s.idle);turn+=Math.abs(s.rate)/HZ;
    if(!first&&s.status==="arrived"&&index<points.length)first=s.frame;
  }
  if(mover)mover.phase=phase;
  if(invalid||first)throw Error("Invalid task schedule: "+task.key);
  const end=s.status==="flying"?"timeout":s.status;
  if(interventions!==s.interventions)throw Error("Intervention mismatch");
  const residual=distance(s.p,last.p);
  return {task:task.key,scene:w.id,map:w.seed,scenario:task.name,cap,mode,seed:actor?.seed??0,
    checkpoint:actor?.steps??0,end,cause:s.collision?.kind??(end==="arrived"?"":end),
    elapsed:s.time,afterChange:Math.max(0,s.time-last.frame/HZ),path:s.distance,speed:s.distance/Math.max(s.time,1/HZ),
    peak:s.peak,minFree:s.minFree,finalError:residual,decisions:s.ticks,interventions:s.interventions,overrides,
    rawDecisions,bursts:intercept,scheduled:points.length-1,changed:changes,behind,latencyFrames:worstLatency,
    maxIdle,stalled:stall/HZ,awayTicks:away,turns:turn/(2*Math.PI),nearTicks,peakHeight,lowHeight,
    lastX:s.p[0],lastY:s.p[1],lastZ:s.p[2]};
}
