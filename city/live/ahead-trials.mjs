import {district} from "./districts.mjs";
import {challenge,districtTrial,monitorDistrict} from "./district-trials.mjs";
import {courts} from "./courts.mjs";
import {prepareAlley} from "./alleys.mjs";
import {bindAhead} from "./ahead.mjs";
import {distance,norm} from "../world.mjs";
import cfg from "./ahead.json" with {type:"json"};

export const housingMap=(layout,map)=>layout==="courts"?courts(map):district("lanes",map);
export function housingTask(w,name,cap){
  const q=challenge(w,name,cap);
  if(w.fine)q.key=q.key.replace(/^lanes/,"courts");
  return q;
}
export function housingRun(w,q,mode,actor,record=false,mask=false){
  const run=districtTrial(w,q,mode,actor,record),{s}=run;
  // districtTrial applies a scheduled retarget *inside* tick. Warm the new
  // route for the next policy tick, never advance physics to do so.
  if(w.fine){
    const tick=run.tick,select=run.setGoal;
    const prepare=()=>{
      if(["guided","guard","geo"].includes(run.mode)&&!prepareAlley(s)){
        s.status=run.last="unreachable";run.failed++;
        run.event("无法规划");
      }
    };
    run.setGoal=(x,z,source)=>{
      if(!select(x,z,source))return false;
      if(s.frame%6===0)prepare();
      return true;
    };
    run.tick=()=>{
      if(s.status==="flying"&&s.frame%6===0)prepare();
      tick();
    };
  }
  if(actor?.version===cfg.version)bindAhead(run,actor,mask);
  return run;
}

export function housingScore(w,q,mode,actor,record=false,mask=false){
  const run=housingRun(w,q,mode,actor,record,mask),{s}=run;
  const monitor=monitorDistrict(w);
  let last=0,edits=0,bursts=0,waiting=0,marker=1,behind=0,longest=0,previous=false,progress=0,contact=0;
  while(s.status==="flying"){
    if(q.targets[marker]?.frame===s.frame){
      const [x,,z]=q.targets[marker].p;
      if((x-s.p[0])*s.v[0]+(z-s.p[2])*s.v[2]<0)behind++;
    }
    run.tick();monitor.record(s);
    longest=Math.max(longest,s.idle);
    if(s.ticks===last)continue;
    const d=s.decision;
    if(d.reason){
      if(!previous)bursts++;
      if(d.reason==="progress")progress++;
      if(d.rawFree<=0)contact++;
      edits++;
    }
    previous=!!d.reason;last=s.ticks;
    if(d.goal!==marker){
      const n=s.frame-1-q.targets[marker].frame;
      if(n<0||n>=6)throw Error("Retargeting latency "+n);
      waiting=Math.max(waiting,n);marker=d.goal;
    }
  }
  const err=distance(s.p,s.goal);
  if(s.status==="arrived"&&(err>1.600001||norm(s.v)>2.500001||marker!==q.targets.length))throw Error("Unverified arrival");
  if(last!==s.ticks||edits!==s.interventions)throw Error("Mismatched control counts");
  const result={task:q.key,scene:w.profile==="courts"?"courts":"lanes",map:q.map,name:q.name,cap:q.cap,
    mode,model:mask?"masked":actor?.version??"geometry",seed:actor?.seed??0,steps:actor?.steps??0,
    status:s.status,hit:s.collision?.kind??null,seconds:s.time,metres:s.distance,meanSpeed:s.time?s.distance/s.time:0,
    peak:s.peak,free:s.minFree,remaining:err,decisions:last,edits,progress,contact,bursts,changed:marker-1,
    invalid:run.invalid,maxWait:waiting,behind,longest,...monitor.summary()};
  return {result,run};
}
export function housingTotals(rows){
  const sum=k=>rows.reduce((a,b)=>a+b[k],0);
  const n=rows.length,ok=rows.filter(r=>r.status==="arrived");
  const mean=k=>ok.length?ok.reduce((a,b)=>a+b[k],0)/ok.length:null;
  const count=k=>rows.filter(r=>r.status===k).length;
  return {n,arrived:ok.length,collision:count("collision"),timeout:count("timeout"),
    unreachable:count("unreachable"),meanTime:mean("seconds"),meanLength:mean("metres"),meanSpeed:mean("meanSpeed"),
    peak:Math.max(...rows.map(r=>r.peak)),meanMinimum:sum("free")/n,successfulMinimum:mean("free"),
    decisions:sum("decisions"),edits:sum("edits"),editRate:sum("edits")/Math.max(1,sum("decisions")),
    progress:sum("progress"),contact:sum("contact"),bursts:sum("bursts"),portals:sum("portals"),
    invalid:sum("invalid"),behind:sum("behind"),maxWait:Math.max(...rows.map(r=>r.maxWait)),
    changed:sum("changed"),stalled:rows.filter(r=>r.longest>3).length};
}
