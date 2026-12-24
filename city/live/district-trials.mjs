import protocol from "./district-protocol.json" with {type:"json"};
import {atGround,margin,moving,objectDistance,valid,BODY} from "./scene.mjs";
import {createState,HZ} from "./dynamics.mjs";
import {distance,random,norm} from "../world.mjs";
import {districtSession} from "./districts.mjs";

// All targets are drawn from the map and episode key, not a rollout.
// Independent of each controller's position, path, speed and success.
export function challenge(w,name,cap){
  const n=protocol.tasks.indexOf(name);
  const seed=w.seed*631+(protocol.profiles.indexOf(w.id)+1)*541+n*686;
  const rng=random(seed),shift=rng()<.5?-1:1;
  const sample=(frame,box,allow=()=>true,near=false)=>{
    for(let i=0;i<6000;i++){
      const [a,b,c,d]=box;
      const p=atGround(w,a+rng()*(b-a),c+rng()*(d-c));
      if(!valid(w,p,frame/HZ,near?.62:1.17)||!allow(p))continue;
      if(near&&margin(w,...p,null)>1.05)continue;
      return p;
    }
    throw Error("Sampling failed: "+[w.id,w.seed,name,frame]);
  };
  const across=(dir,lo,hi,loZ,hiZ)=>[dir*lo,dir*hi,loZ,hiZ];
  const startZone=across(shift,73,95,-46,46);
  const far=across(-shift,68,93,-46,46);
  let start=sample(0,startZone),closure=null;
  const targets=[];
  const add=(frame,area,near=false)=>targets.push({frame,p:sample(frame,area,()=>true,near)});
  if(name==="opposite")add(0,far);
  else if(name==="near")add(0,far,true);
  else if(name==="switch"){
    start=sample(0,across(shift,40,66,-30,30));
    add(0,far);
    add(103,across(shift,84,95,-26,26));
    add(222,across(-shift,66,90,30,51));
    add(313,across(shift,4,44,-53,-28));
  }else if(name==="special"){
    if(w.id==="han"){
      start=sample(0,across(shift,74,94,-3,3));
      add(0,across(-shift,72,91,-3,3));
      add(179,across(-shift,11,39,-54,-41));
      add(553,across(-shift,51,93,24,52));
    }else if(w.id==="plaza"){
      start=sample(0,across(shift,78,93,-6,6));
      add(0,across(-shift,66,90,-6,6));
      add(137,[-11,10,41,54]);
      add(273,across(-shift,72,92,-10,11));
    }else if(w.id==="tiandi"){
      start=atGround(w,shift*89,0);
      targets.push({frame:0,p:atGround(w,-shift*89,0)});
      closure=193;
    }else if(w.id==="lanes"){
      start=sample(0,across(shift,86,95,-47,49));
      add(0,across(-shift,86,95,-50,50));
    }else{
      start=sample(0,across(shift,48,67,-9,8));
      add(0,across(-shift,69,94,-8,8));
    }
  }else throw Error("Unknown task "+name);
  return {key:[w.id,w.seed,name,cap].join("."),scene:w.id,map:w.seed,name,cap,seed,start,targets,closure};
}

export function districtTrial(w,task,mode,actor,record=true){
  const {seed,targets,cap,start}=task;
  const run=districtSession(w,mode,actor,cap,seed,false,record);
  const {s}=run;
  Object.assign(s,createState(w,start,targets[0].p,cap,seed));
  if(!valid(w,s.p,0)||!valid(w,s.goal,0))throw Error("Unsafe reset "+task.key);
  run.trail=[s.p.slice()];
  run.targets=[{time:0,p:s.goal.slice(),number:1,source:"experiment"}];
  run.events=[];
  run.event("街区任务 · "+task.key,{mode,model:run.model(),start,goal:s.goal.slice(),seed,profile:w.profile});
  const solid=w.buildings[0]||w.trees[0];
  if(run.setGoal(solid.x,solid.z,"rejection-test"))throw Error("Invalid target accepted");
  const tick=run.tick;
  let i=1;
  run.trial={...task,id:w.id,profile:"district",mode};
  run.release=()=>{if(run.trial){run.trial=null;run.event("切换至自由任务")}};
  run.tick=()=>{
    if(s.status!=="flying")return;
    if(run.trial){
      if(s.frame===task.closure){
        if(!run.toggleGate().ok)throw Error("Closure not applied "+task.key);
      }
      if(s.frame===targets[i]?.frame){
        const g=targets[i++].p;
        if(!run.setGoal(g[0],g[2],"experiment"))throw Error("Invalid schedule "+task.key);
      }
    }
    tick();
    if(!run.trial)return;
    if(s.status==="arrived"&&i!==targets.length)throw Error("Premature arrival "+task.key);
    if(s.status==="flying"&&s.frame>=targets.at(-1).frame+protocol.stop_seconds*HZ){
      s.status=run.last="timeout";run.failed++;run.event("任务超时");
    }
  };
  return run;
}

// Portal counted only if the centre passed from one end plane to the other
// inside the opening, not just because it touched a 2D outline.
export function monitorDistrict(w){
  const seen=new Set(),entries=new Map(),near=new Set();
  let walkerMin=Infinity,moverMin=Infinity;
  const record=s=>{
    for(const [id,o] of (w.passages||[]).entries()){
      if(Math.abs(s.p[2]-o.z)>=o.span/2||s.p[1]+BODY>o.y){entries.delete(id);continue}
      const dx=s.p[0]-o.x;
      if(Math.abs(dx)>=o.width/2){
        const sign=Math.sign(dx);
        if(entries.get(id)===-sign)seen.add(id);
        entries.set(id,sign);
      }
    }
    if(s.frame%3!==0)return;
    for(const a of w.movers){
      const d=objectDistance(moving(w,a,s.time),...s.p)-BODY;
      if(d<2)near.add(a.id);
      moverMin=Math.min(moverMin,d);
      if(a.kind==="pedestrian")walkerMin=Math.min(walkerMin,d);
    }
  };
  const summary=()=>({portals:seen.size,closeActors:near.size,
    pedestrianMin:Number.isFinite(walkerMin)?walkerMin:null,actorMin:Number.isFinite(moverMin)?moverMin:null});
  return {record,summary};
}

export function scoreDistrict(w,task,mode,actor,record=false){
  const run=districtTrial(w,task,mode,actor,record),{s}=run;
  const counts=monitorDistrict(w);
  let last=0,marker=1,behind=0,delay=0,longest=0,turns=0,progress=0,segments=0,previous=false;
  while(s.status==="flying"){
    if(task.targets[marker]?.frame===s.frame){
      const [x,,z]=task.targets[marker].p;
      if((x-s.p[0])*s.v[0]+(z-s.p[2])*s.v[2]<0)behind++;
    }
    run.tick();
    if(s.ticks!==last){
      last=s.ticks;
      if(s.decision.reason==="progress")progress++;
      if(s.decision.reason&&!previous)segments++;
      previous=!!s.decision.reason;
      if(s.decision.goal!==marker){
        const n=s.frame-1-task.targets[marker].frame;
        if(n>=6||n<0)throw Error("Goal update latency "+n);
        delay=Math.max(delay,n);
        marker=s.decision.goal;
      }
    }
    longest=Math.max(longest,s.idle);
    turns+=Math.abs(s.rate)/HZ;
    counts.record(s);
  }
  const result={task:task.key,scene:w.id,map:w.seed,scenario:task.name,cap:task.cap,mode,
    seed:actor?.seed??0,checkpoint:actor?.steps??0,end:s.status,cause:s.collision?.kind||"",
    elapsed:s.time,path:s.distance,speed:s.distance/s.time,peak:s.peak,minFree:s.minFree,finalError:distance(s.p,s.goal),
    decisions:s.ticks,interventions:s.interventions,progress,segments,closed:Number(!!s.w.closed),
    invalid:run.invalid,scheduled:task.targets.length-1,changed:marker-1,behind,latencyFrames:delay,maxIdle:longest,
    turns:turns/(2*Math.PI),...counts.summary()};
  if(s.status==="arrived"&&(result.finalError>1.60001||norm(s.v)>2.50001))throw Error("Arrival limit");
  return {result,run};
}
