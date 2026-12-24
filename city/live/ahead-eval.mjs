// Fresh layouts, identical goals, time limits and dynamics per method.
// Keep all rows. Freeze weights and configuration before evaluating maps.
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync} from "node:fs";
import {resolve} from "node:path";
import {gzipSync,gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {aheadPlan,aheadPolicy} from "./ahead-model.mjs";
import {localPolicy} from "./local-model.mjs";
import {housingMap,housingTask,housingScore,housingTotals} from "./ahead-trials.mjs";
import {snapshot} from "./session.mjs";
import {report,root,dir,json,checksum,chosen,readSelection} from "./models.mjs";
import {interventions} from "./interventions.mjs";
import cfg from "./ahead.json" with {type:"json"};

const out=resolve(report,"ahead"),work=resolve(root,"runs/fpv/ahead/evaluation");
const plan=aheadPlan();
assert.equal(plan.config,checksum(resolve(dir,"ahead.json")));
const methods=[{mode:"geo",method:"geo",actor:null}];
for(const seed of cfg.seeds){
  const a=aheadPolicy(seed),b=localPolicy(seed);
  methods.push({mode:"ppo",method:"ppo",actor:chosen(readSelection(),"ppo",seed)});
  for(const mode of ["guided","guard"]){
    methods.push({mode,method:"local-"+mode,actor:b});
    methods.push({mode,method:"ahead-"+mode,actor:a});
    methods.push({mode,method:"masked-"+mode,actor:a,mask:true});
  }
}
const byName=[...new Set(methods.map(m=>m.method))];
const files=["ahead.json","ahead.mjs","ahead-worker.mjs","ahead.py","ahead-trials.mjs","ahead-validate.mjs",
  "ahead-model.mjs","ahead-eval.mjs","train.py","districts.mjs","district-trials.mjs","courts.mjs","alleys.mjs",
  "dynamics.mjs","navigator.mjs","session.mjs","scene.mjs","../world.mjs","subgoal.mjs","district-protocol.json",
  "models.mjs","local-model.mjs","specialist.mjs","interventions.mjs","ahead-protocol.md"];
const manifest={selection:checksum(resolve(out,"selection.json")),local:checksum(resolve(report,"local/selection.json")),
  baseline:checksum(resolve(root,"models/live/fpv-4/selection.json")),sources:Object.fromEntries(
    files.map(k=>[k,checksum(resolve(dir,k))])),layouts:cfg.layouts,test:cfg.test,checks:cfg.checks,caps:cfg.caps};
const signature=JSON.stringify(manifest);
mkdirSync(work,{recursive:true});
const cache=resolve(work,"manifest.json");
if(existsSync(cache))assert.equal(JSON.stringify(JSON.parse(readFileSync(cache))),signature,"Incompatible evaluation checkpoint");
else json(cache,manifest);
const records=[],examples={},index={},tasks=[];
const labels={arrived:0,collision:1,timeout:2,unreachable:3};
function measure(key,w,q,m){
  const path=resolve(work,key+".json.gz");
  if(process.argv.includes("--resume")&&existsSync(path))return JSON.parse(gunzipSync(readFileSync(path)));
  const {run,result}=housingScore(w,q,m.mode,m.actor,true,!!m.mask);
  const info=snapshot(run);
  assert.equal(info.logs.length,info.decisions);
  assert.equal(result.invalid,1);
  assert.ok(result.decisions>0||result.status==="unreachable");
  const stats=interventions(info.logs);
  assert.equal(stats.edits,result.edits);
  const neural=m.actor?.version===cfg.version;
  let transverse=0,retained=0;
  for(const d of info.logs){
    if(neural){
      assert.equal(d.preview.length,cfg.extra);
      assert.equal(d.preview.every(x=>x===0),!!m.mask);
      assert.equal(d.obs.length+d.preview.length,96);
    }
    // Count commands actually executed, not merely evaluated. In goal
    // coordinates the geometric request has zero lateral component.
    if(d.model&&!d.reason){
      retained++;
      const dx=d.waypoint[0]-d.x[0],dz=d.waypoint[2]-d.x[2];
      const cross=Math.abs(d.cmd[2]*dx-d.cmd[0]*dz)/Math.max(.001,Math.hypot(dx,dz));
      if(cross>.10)transverse++;
    }
  }
  if(!m.actor)assert.equal(retained,0);
  else assert.equal(retained+result.edits,result.decisions);
  const record={key,method:m.method,...result,retained,transverse};
  const trace={...info,scene:result.scene,logs:info.logs.map(({inferenceMs,...d})=>d),record};
  // Retain complete time series locally. A gzipped file is a checkpoint
  // only after atomic rename. The manifest above rejects stale versions.
  writeFileSync(path+".tmp",gzipSync(JSON.stringify(trace),{level:1}));
  renameSync(path+".tmp",path);
  return trace;
}
for(const layout of cfg.layouts)for(const map of cfg.test){
  const w=housingMap(layout,map);
  const t0=performance.now();
  for(const name of cfg.checks)for(const cap of cfg.caps){
    const q=housingTask(w,name,cap);
    tasks.push({...q,scene:layout});
    for(const m of methods){
      const key=q.key+"."+m.method+"."+(m.actor?.seed??0);
      const trace=measure(key,w,q,m);
      const row=trace.record;
      assert.equal(row.key,key);
      const example=[layout,m.method,row.status].join(".");
      // The public sample is the first encountered case of each kind,
      // not a replay selected after inspecting the trajectory.
      if(!examples[example]){
        const file=resolve(out,key+".json.gz");
        writeFileSync(file,gzipSync(JSON.stringify(trace)));
        examples[example]={key,sha256:checksum(file)};
      }
      assert.ok(Object.hasOwn(labels,row.status));
      records.push(row);
      index[key]=[row.status,+row.seconds.toFixed(6),+row.free.toFixed(6),row.edits];
    }
  }
  console.log(layout,map,records.length,((performance.now()-t0)/1000).toFixed(1)+" s");
}
const expected=cfg.layouts.length*cfg.test.length*cfg.checks.length*cfg.caps.length;
assert.equal(records.length,expected*methods.length);
assert.equal(Object.keys(index).length,records.length);
const rollup=rows=>Object.fromEntries(byName.map(name=>{
  const group=rows.filter(r=>r.method===name),totals=housingTotals(group);
  const retained=group.reduce((a,b)=>a+b.retained,0),transverse=group.reduce((a,b)=>a+b.transverse,0);
  return [name,{...totals,retained,transverse}];
}));
const groups=rollup(records);
const by=(key,values)=>Object.fromEntries(values.map(value=>[value,rollup(records.filter(row=>row[key]===value))]));
const bySeed=Object.fromEntries(cfg.seeds.map(seed=>[seed,rollup(records.filter(row=>!row.seed||row.seed===seed))]));
const result={n:records.length,uniqueTasks:expected,groups,bySeed,byLayout:by("scene",cfg.layouts),
  byCap:by("cap",cfg.caps),byCase:by("name",cfg.checks),examples};
json(resolve(out,"results.json"),result);json(resolve(out,"tasks.json"),tasks);
const keys=Object.keys(records[0]);
const csv=[keys.join(","),...records.map(row=>keys.map(k=>row[k]??"").join(","))].join("\n")+"\n";
writeFileSync(resolve(out,"episodes.csv"),csv);
const table=group=>Object.fromEntries(Object.entries(group).map(([method,g])=>[method,
  [g.n,g.arrived/g.n,g.collision/g.n,g.editRate]]));
const stats=table(groups),scenes={},speeds={};
for(const layout of cfg.layouts){
  const byLayout=records.filter(r=>r.scene===layout);
  scenes[layout]=table(rollup(byLayout));
  for(const cap of cfg.caps)speeds[layout+"."+cap]=table(rollup(byLayout.filter(r=>r.cap===cap)));
}
json(resolve(out,"index.json"),{methods:stats,scenes,speeds,results:index});
manifest.outputs=Object.fromEntries(["episodes.csv","results.json","tasks.json","index.json"].map(name=>[name,checksum(resolve(out,name))]));
json(resolve(out,"manifest.json"),manifest);
console.log(stats);
