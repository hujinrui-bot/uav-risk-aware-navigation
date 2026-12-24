// A timed series of requests, not a path: no controller state, velocity or
// position is specified after initialisation. The final target is allowed
// to carry beyond the 100 s boundary, as in the district long runs.
import {survey,streetFlight,starts} from "./survey.mjs";
import {HZ} from "./dynamics.mjs";
import {interventions} from "./interventions.mjs";
import {snapshot} from "./session.mjs";

export const surveyed={id:"survey",seconds:100,seed:1024,start:0,cap:11,
  changes:[[41.15,2],[64.55,3],[86.35,1]]};

export function surveyTour(actor,seconds=null,mode="guard"){
  const spec=surveyed,frames=Math.round((seconds??spec.seconds)*HZ);
  if(frames<=0||frames>HZ*spec.seconds)throw Error("Invalid duration");
  const w=survey();
  const run=streetFlight(w,spec.start,mode,actor,spec.cap,true,spec.seed,true),{s}=run;
  const changes=new Map(spec.changes.map(([t,i])=>[Math.round(t*HZ),starts[i].to]));
  // Request a return across the whole district on the first arrival.
  const randomGoal=run.randomGoal;
  run.randomGoal=()=>run.arrivals===1&&run.setGoal(...starts[1].to,"return")||randomGoal();
  function tick(){
    if(s.status!=="flying"||s.frame>=frames)return false;
    const p=changes.get(s.frame);
    if(p&&!run.setGoal(...p,"timed"))run.event("计划目标被拒绝",{attempt:p});
    run.tick();
    return true;
  }
  function summary(){
    const record=snapshot(run);
    const {segments,...stats}=interventions(record.logs);
    return {...record,scene:"survey",job:"survey",requestedFrames:frames,
      completed:s.frame===frames&&run.failed===0,frames:s.frame,trees:w.trees.length,
      buildings:w.buildings.length,movers:w.movers.length,area:w.area,study:"local",filter:"original",
      gateChanges:0,portals:0,audit:{...stats,bursts:segments.length}};
  }
  return {run,tick,summary,frames,spec};
}
