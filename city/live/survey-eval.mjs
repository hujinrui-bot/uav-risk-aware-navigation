// Development stress test. One inspected OSM extract cannot support an
// independent-map generalisation claim. Keep it apart from district-eval.
import assert from "node:assert/strict";
import {writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {gzipSync} from "node:zlib";
import {cfg,report,root,json,checksum,dir,readSelection,chosen} from "./models.mjs";
import {localPolicy,localSelection} from "./local-model.mjs";
import {interventions} from "./interventions.mjs";
import {starts,survey,streetFlight,cellSize} from "./survey.mjs";
import {surveyTour,surveyed} from "./survey-tour.mjs";
import {distance} from "../world.mjs";
import {snapshot} from "./session.mjs";
import {STRIDE,HZ} from "./dynamics.mjs";

const rapid=process.argv.includes("--rapid");
const out=resolve(report,"survey",rapid?"rapid":"."),tours=resolve(report,"tours");
const logs=resolve(root,"runs/fpv/survey");
for(const path of [out,tours,logs])mkdirSync(path,{recursive:true});
const plan=readSelection(),def=localSelection().defaultSeed;
const w=survey(),methods=[{mode:"geo",actor:null}];
for(const seed of cfg.seeds){
  const actor=localPolicy(seed);
  methods.push({mode:"ppo",actor:chosen(plan,"ppo",seed)},{mode:"guided",actor},{mode:"guard",actor});
}
const dynamics=[15311,15312,15313,15314];
const sources=["survey.mjs","alleys.mjs","survey-tour.mjs","survey-eval.mjs","session.mjs",
  "scene.mjs","dynamics.mjs","navigator.mjs","districts.mjs"];
// In the pilot the new goal could already have been reached at frame 653.
// Preserve it as a separate result; shorten only the second interval here.
const changes=rapid?[309,403]:[309,653];
const cases=[];
for(let index=0;index<starts.length;index++)for(const cap of cfg.speed_caps)
  for(const seed of dynamics)for(const reverse of [false,true])cases.push({index,cap,seed,reverse});
const protocol={role:"single exposed layout; simulation stress test only",map:w.profile,seed:w.seed,
  cellSize,center:w.center,angle:w.angle,buildings:w.buildings.length,trees:w.trees.length,movers:w.movers.length,
  shapes:checksum(resolve(root,"docs/city/wuhan.json")),starts,dynamics,changes,physicsHz:HZ,
  controls:methods.map(({mode,actor})=>[mode,actor?.seed??0,actor?.version??"geometry"]),
  rules:"Invalid click at frame 45; in switch tasks request goals (index+1) and (index+2) mod 4. Success requires all scheduled changes and arrival at final goal. No restart.",
  source:Object.fromEntries(sources.map(x=>[x,checksum(resolve(dir,x))])),
  selection:checksum(resolve(report,"local","selection.json")),surveyed};
json(resolve(out,"protocol.json"),protocol);
const records=[],examples={};
function pack(q){
  return gzipSync(JSON.stringify({...q,logs:q.logs.map(({inferenceMs,...d})=>d)}));
}
function runCase({index,cap,seed,reverse},{mode,actor}){
  const run=streetFlight(w,index,mode,actor,cap,false,seed,true),{s}=run;
  const key=[index,cap,seed,reverse?"switch":"direct",mode,actor?.seed||0].join(".");
  let waiting=-1,maxWait=0,behind=0,requested=0;
  while(s.status==="flying"){
    if(s.frame===45){
      const o=w.buildings.find(b=>Math.abs(b.x)<80&&Math.abs(b.z)<50).boxes[0];
      const prev=s.goalId;
      assert.ok(!run.setGoal(o.x,o.z,"invalid"));
      assert.equal(s.goalId,prev);
    }
    const step=changes.indexOf(s.frame);
    if(reverse&&step!==-1){
      const before=[...s.p,...s.v,...s.a,s.yaw,s.time,s.frame];
      const p=starts[(index+step+1)%starts.length].to;
      requested++;
      if(run.setGoal(...p,"timed")){
        if(s.v[0]*(p[0]-s.p[0])+s.v[2]*(p[1]-s.p[2])<0)behind++;
        waiting=s.frame;
      }
      assert.deepEqual([...s.p,...s.v,...s.a,s.yaw,s.time,s.frame],before);
    }
    const frame=s.frame;
    run.tick();
    if(waiting!==-1&&frame%STRIDE===0&&s.status!=="unreachable"){
      assert.equal(s.decision.goal,s.goalId);
      maxWait=Math.max(maxWait,frame-waiting);
      assert.ok(maxWait<STRIDE);
      waiting=-1;
    }
    assert.ok(s.time<80);
  }
  const {edits,progress,clearance,contactForecast,segments}=interventions(run.logs);
  assert.equal(edits,s.interventions);
  const status=s.status==="arrived"&&reverse&&run.replaced!==changes.length?"incomplete":s.status;
  const result={key,index,cap,seed,reverse,mode,modelSeed:actor?.seed??0,model:actor?.version??null,
    status,seconds:s.time,metres:s.distance,meanSpeed:s.distance/s.time,peak:s.peak,
    free:s.minFree,decisions:s.ticks,edits,progress,clearance,contactForecast,bursts:segments.length,
    requested,changed:run.replaced,behind,maxWait,invalid:run.invalid,remaining:distance(s.p,s.goal),
    hit:s.collision?.kind??null,delay:s.delay,accel:s.maxAccel,tau:s.tau};
  records.push(result);
  const example=mode+"-"+status+(reverse?"-switch":"");
  if(!examples[example]){
    const file=resolve(out,key+".json.gz");
    writeFileSync(file,pack({...snapshot(run),scene:"survey",case:result}));
    examples[example]={key,sha256:checksum(file)};
  }
}
function totals(rows){
  const count=status=>rows.filter(r=>r.status===status).length;
  const n=rows.length,success=rows.filter(r=>r.status==="arrived");
  const total=k=>rows.reduce((a,b)=>a+b[k],0);
  const mean=k=>success.length?success.reduce((a,b)=>a+b[k],0)/success.length:null;
  return {n,arrived:success.length,collision:count("collision"),timeout:count("timeout"),
    unreachable:count("unreachable"),incomplete:count("incomplete"),meanSuccessfulTime:mean("seconds"),
    meanSuccessfulLength:mean("metres"),meanSuccessfulSpeed:mean("meanSpeed"),peak:Math.max(...rows.map(r=>r.peak)),
    meanMinimum:total("free")/n,interventions:total("edits"),decisions:total("decisions"),
    editRate:total("edits")/total("decisions"),forecasts:total("contactForecast"),progress:total("progress"),
    changed:total("changed"),behind:total("behind"),rejected:total("invalid"),maxWait:Math.max(...rows.map(r=>r.maxWait))};
}
if(!process.argv.includes("--tour-only")){
  for(const c of cases)for(const m of methods)runCase(c,m);
  const groups={};
  for(const mode of ["geo","ppo","guided","guard"]){
    const rows=records.filter(r=>r.mode===mode);
    const group=(field,keys)=>Object.fromEntries(keys.map(key=>[key,totals(rows.filter(r=>r[field]===key))]));
    groups[mode]={...totals(rows),bySpeed:group("cap",cfg.speed_caps),byChanges:group("reverse",[false,true]),
      bySeed:group("modelSeed",mode==="geo"?[0]:cfg.seeds)};
    console.log(mode,JSON.stringify(totals(rows)));
  }
  writeFileSync(resolve(out,"episodes.json.gz"),gzipSync(JSON.stringify(records)));
  json(resolve(out,"results.json"),{cases:cases.length,count:records.length,groups,examples,
    episodes:checksum(resolve(out,"episodes.json.gz")),protocol:checksum(resolve(out,"protocol.json"))});
}
if(rapid)process.exitCode=0;
else {
const results=[];
for(const seed of cfg.seeds){
  const t=surveyTour(localPolicy(seed));
  while(t.tick()){}
  const q=t.summary();
  const {history,events,targets,logs:obs,...row}=q;
  const file="survey-"+seed+".json.gz";
  const bytes=pack(q);
  writeFileSync(resolve(logs,file),bytes);
  writeFileSync(resolve(tours,file),bytes);
  results.push({...row,targets,archive:file,sha256:checksum(resolve(tours,file))});
  console.log(file,row.completed,row.metres.toFixed(1),row.interventions,row.arrivals,row.changed);
}
json(resolve(out,"tours.json"),{defaultSeed:def,results});
}
