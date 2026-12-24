// Follow-up to two observed collisions, not a rerun or a replacement of test/.
import {resolve} from "node:path";
import {gzipSync} from "node:zlib";
import {mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {distance} from "../world.mjs";
import {advance} from "./navigator.mjs";
import {scene} from "./scene.mjs";
import {createState,HZ,retarget} from "./dynamics.mjs";
import {makeTask,cases,fly} from "./tasks.mjs";
import {session} from "./session.mjs";
import {missions} from "./missions.mjs";
import {amend,variants} from "./protection.mjs";
import {cfg,dir,root,report,chosen,readSelection,json,checksum} from "./models.mjs";

const plan=readSelection();
const actors=cfg.seeds.map(seed=>chosen(plan,"ppo",seed));
const diagnostic=process.argv.includes("--diagnostic"),dev=process.argv.includes("--dev");
const maps=dev?[32001,32002]:Array.from({length:8},(_,k)=>61001+k);
const out=resolve(dev?resolve(root,"runs/fpv"):report,"filter");
mkdirSync(out,{recursive:true});

function episode(w,task,mode,actor,version,log=null) {
  const continuous=typeof task==="string";
  const spec=continuous?missions[task]:task;
  const moving=spec.encounter&&w.movers[spec.encounter.id],phase=moving?.phase;
  if(moving)moving.phase=spec.encounter.phase;
  const run=continuous?session(w,mode,actor,spec.cap,spec.seed,true,false):null;
  const s=run?.s??createState(w,spec.start,spec.points[0].p,spec.cap,spec.seed);
  const limit=continuous?spec.seconds*HZ:spec.points.at(-1).frame+65*HZ;
  let next=continuous?0:1,arrival=0,changes=0,modified=0,bursts=0,prev=false,variation=0;
  let ms=0,rawWorse=0,count=0;
  const audit=(original,state)=>{
    const t=performance.now();
    const d=amend(state,original,version);
    ms+=performance.now()-t;
    if(d!==original)modified++;
    variation+=distance(d.cmd,state.prior);
    if(!prev&&d.reason)bursts++;
    if(d.reason)count++;
    prev=!!d.reason;
    if(d.reason&&d.free<d.rawFree)rawWorse++;
    if(log){
      const {inferenceMs,...record}=d;
      log.push({...record,p:state.p.slice(),v:state.v.slice(),target:state.goal.slice(),
        obs:Array.from(state.obs),gap:state.free,measured:state.measured.map(o=>({...o}))});
    }
  };
  while(s.status==="flying"&&s.frame<limit){
    if(continuous){
      if(s.frame===Math.round(spec.changes[next]*HZ)){
        assert.ok(run.randomGoal());changes++;next++;
      }
    }else if(spec.points[next]?.frame===s.frame){
      const [x,,z]=spec.points[next++].p;
      assert.ok(retarget(s,x,z));changes++;
    }
    advance(s,mode,actor,audit);
    if(s.status==="arrived"){
      arrival++;
      if(continuous)assert.ok(run.randomGoal());
      else assert.equal(next,spec.points.length);
    }
    if(continuous&&s.status==="flying"&&s.time-s.lastGoalChange>65)s.status="timeout";
  }
  if(moving)moving.phase=phase;
  assert.equal(count,s.interventions);
  const end=s.status==="flying"?(continuous?"completed":"timeout"):s.status;
  return {task:continuous?task:task.key,scene:w.id,map:w.seed,scenario:continuous?"continuous":task.name,
    cap:s.cap,mode,seed:actor.seed,version,end,cause:s.collision?.kind??"",elapsed:s.time,path:s.distance,
    speed:s.distance/s.time,minFree:s.minFree,decisions:s.ticks,interventions:s.interventions,bursts,changes,arrival,
    modified,lowerForecast:rawWorse,meanCommandChange:variation/s.ticks,extraMsPerDecision:ms/s.ticks};
}

const diagnosis=[];
for(const version of variants)for(const kind of ["cross","plaza"]){
  const log=[],w=kind==="cross"?scene("han",41009):scene("plaza");
  const spec=kind==="cross"?makeTask(w,"cross",5):"plaza";
  const row=episode(w,spec,kind==="cross"?"shield":"guard",actors[2],version,log);
  if(version==="original"){
    assert.equal(row.end,"collision");
    assert.equal(row.cause,"drone");
    assert.ok(Math.abs(row.elapsed-(kind==="cross"?79:1444)/60)<1e-8);
  }
  const {extraMsPerDecision,...summary}=row;
  diagnosis.push(summary);
  console.log(row.task,row.version,row.end,row.elapsed.toFixed(3),row.minFree.toFixed(3),row.interventions);
  writeFileSync(resolve(out,kind+"-"+version+".json.gz"),gzipSync(JSON.stringify({summary,log})));
}
json(resolve(out,"diagnosis.json"),diagnosis);
if(!diagnostic){
  const rows=[];
  const profiles=[["tower","field"],["han","benchmark"],["plaza","field"]];
  for(const [id,profile] of profiles)for(const map of maps){
    const w=scene(id,map,3,profile);
    for(const name of cases)for(const cap of cfg.speed_caps){
      const task=makeTask(w,name,cap);
      for(const mode of ["guard","shield"])for(const actor of actors)for(const version of variants){
        const row=episode(w,task,mode,actor,version);
        if(version==="original"&&map===maps[0]){
          const ref=fly(w,task,mode,actor);
          for(const key of ["end","elapsed","path","minFree","interventions","decisions"])assert.equal(row[key],ref[key]);
        }
        rows.push(row);
      }
    }
    console.log(id,map,rows.length);
  }
  const keys=Object.keys(rows[0]);
  const csv=resolve(out,"episodes.csv");
  writeFileSync(csv,[keys.join(","),...rows.map(r=>keys.map(k=>r[k]).join(","))].join("\n")+"\n");
  json(resolve(out,"manifest.json"),{profiles,maps,scenarios:cases,caps:cfg.speed_caps,seeds:cfg.seeds,variants,
    episodes:rows.length,table:checksum(csv),sources:Object.fromEntries(["navigator.mjs","tasks.mjs","scene.mjs",
    "dynamics.mjs","protection.mjs","filter-audit.mjs"].map(p=>[p,checksum(resolve(dir,p))]))});
  for(const [key,group] of Object.entries(Object.groupBy(rows,r=>r.mode+"/"+r.version))){
    const totals=k=>group.reduce((a,r)=>a+r[k],0);
    console.log(key,group.length,group.filter(r=>r.end==="arrived").length,group.filter(r=>r.end==="collision").length,
      (totals("interventions")/totals("decisions")).toFixed(4));
  }
}
