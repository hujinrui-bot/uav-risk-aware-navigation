// Second computation, in the opposite map order, via the page's live trial
// interface. Do not supply any saved positions, commands, or expected values.
import {readFileSync, mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {Worker,isMainThread,workerData,parentPort} from "node:worker_threads";
import {chosen,readSelection,report,json,checksum,dir} from "./models.mjs";
import {localPolicy} from "./local-model.mjs";
import {trial,checkTrial} from "./trial.mjs";
import protocol from "./district-protocol.json" with {type:"json"};
import assert from "node:assert/strict";

const plan=readSelection();
const read=(...parts)=>JSON.parse(readFileSync(resolve(report,...parts)));
const path=resolve(report,"audit");
const families=["district","local"];
const data=Object.fromEntries(families.map(n=>[n,read(n,"index.json").results]));
const models=Object.fromEntries(protocol.seeds.map(seed=>[seed,{
  ppo:chosen(plan,"ppo",seed),blind:chosen(plan,"blind",seed),local:localPolicy(seed)
}]));
const tasks=read("district","tasks.json").reverse();

function repeat(t){
  const {scene:id,map,name,cap}=t;
  const results=[];
  for(const family of families){
    const methods=family==="local"?["guard","guided","geo"]:protocol.methods.slice().reverse();
    for(const mode of methods)for(const seed of mode==="geo"?[0]:protocol.seeds.slice().reverse()){
      const actor=mode==="geo"?null:models[seed][family==="local"?"local":mode==="blind"?"blind":"ppo"];
      const run=trial({id,map,cap,name,mode,profile:"district"},actor);
      const key=[t.key,mode,seed].join(".");
      const {s}=run;
      assert.deepEqual(s.p,t.start);
      assert.deepEqual(s.goal,t.targets[0].p);
      while(s.status==="flying")run.tick();
      const archived=data[family][key];
      assert.ok(archived);
      const ok=checkTrial(run,archived);
      results.push({family,key,ok,actual:[s.status,s.time,s.minFree,s.interventions,s.distance],archived});
    }
  }
  return results;
}

if(!isMainThread){
  for(const i of workerData)parentPort.postMessage(repeat(tasks[i]));
}else{
  mkdirSync(path,{recursive:true});
  const n=Number(process.env.DISTRICT_WORKERS||3);
  assert.ok(n>0&&n<=8&&Number.isInteger(n));
  const rows=[];
  await Promise.all(Array.from({length:n},(_,i)=>new Promise((ok,bad)=>{
    const workerData=tasks.map((t,j)=>j).filter(j=>j%n===i);
    const worker=new Worker(new URL(import.meta.url),{workerData});
    worker.on("message",batch=>{
      rows.push(...batch);
      if(rows.length%1150===0)console.log(rows.length);
    });
    worker.on("error",bad);
    worker.on("exit",code=>code?bad(Error("Failed audit worker: "+code)):ok());
  })));
  const files=Object.fromEntries(families.map(id=>[id,checksum(resolve(report,id,"index.json"))]));
  const differences=rows.filter(r=>!r.ok).sort((a,b)=>a.key.localeCompare(b.key));
  const result={node:process.version,workers:n,order:"reversed maps, tasks, modes and model seeds, fresh world per run",
    archives:files,audit:checksum(resolve(dir,"archive-audit.mjs")),total:rows.length,
    matching:rows.length-differences.length,outcomesChanged:differences.filter(r=>r.actual[0]!==r.archived[0]).length,
    tolerance:"status and interventions exact, time and minimum clearance absolute error < 0.001",
    columns:["status","seconds","minFree","interventions","metres (audit only)"],differences};
  assert.equal(rows.length,Object.values(data).reduce((n,d)=>n+Object.keys(d).length,0));
  json(resolve(path,"repeat.json"),result);
  console.log(result.total,result.matching,result.outcomesChanged,"disagreements",differences.slice(0,5));
}
