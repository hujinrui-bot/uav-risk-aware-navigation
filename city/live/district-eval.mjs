import {writeFileSync,readFileSync,mkdirSync} from "node:fs";
import {gzipSync} from "node:zlib";
import {resolve} from "node:path";
import {Worker,isMainThread,workerData,parentPort} from "node:worker_threads";
import {district} from "./districts.mjs";
import {challenge,scoreDistrict} from "./district-trials.mjs";
import {weights,report,root,dir,chosen,readSelection,json,checksum} from "./models.mjs";
import {loadActor} from "./navigator.mjs";
import protocol from "./district-protocol.json" with {type:"json"};

const dev=process.argv.includes("--dev"),validation=process.argv.includes("--validate");
if(dev&&validation)throw Error("Choose a single split");
const family=process.argv.includes("--local")?"local":"base";
const maps=dev?protocol.development:validation?protocol.subgoal_validation:protocol.maps;
const name=family==="base"?"district":"local";
const out=resolve(dev?resolve(root,"runs/fpv"):report,name+(validation?"-val":""));
const versions=readSelection(),groups=[["geo",null]];
const saveLogs=!dev&&!validation;
const parts=resolve(root,"runs/fpv/district-logs",family);

for(const seed of protocol.seeds){
  const original=chosen(versions,"ppo",seed);
  let actor=original;
  if(family!=="base"){
    const path=resolve(weights,family,"ppo-"+seed,"actor.json");
    const meta=JSON.parse(readFileSync(resolve(report,family,"models.json"))).find(x=>x.seed===seed);
    if(checksum(path)!==meta.sha256)throw Error("Study weights changed");
    actor=loadActor(JSON.parse(readFileSync(path)));
  }
  for(const mode of protocol.methods.slice(1)){
    if(family!=="base"&&!["guided","guard"].includes(mode))continue;
    groups.push([mode,mode==="blind"?chosen(versions,"blind",seed):actor]);
  }
}

async function one(id,map){
  const world=district(id,map);
  const tasks=[],rows=[],changes=[],examples={},contacts=[];
  for(const name of protocol.tasks)for(const cap of protocol.speeds){
    const task=challenge(world,name,cap);
    tasks.push(task);
    for(const [mode,actor] of groups){
      const {result,run}=scoreDistrict(world,task,mode,actor,saveLogs);
      const key=mode+"."+(result.cause||result.end);
      if(saveLogs&&result.end==="collision"&&!examples[key]){
        examples[key]={task,result,log:run.logs.map(({inferenceMs,...r})=>r)};
      }
      if(saveLogs&&result.interventions){
        const records=run.logs.filter(d=>d.reason).map(d=>[d.t,d.reason,d.rawFree,d.free,d.raw,d.cmd]);
        if(records.length!==result.interventions)throw Error("Intervention mismatch");
        changes.push([task.key,mode,result.seed,records]);
      }
      rows.push(result);
    }
  }
  const encode=(_,v)=>typeof v==="number"?Number(v.toFixed(7)):v;
  if(saveLogs){
    const file=id+"-"+map+".json.gz";
    writeFileSync(resolve(parts,file),gzipSync(JSON.stringify({examples,changes},encode)));
    contacts.push([file,checksum(resolve(parts,file))]);
  }
  return {tasks,rows,contacts};
}
if(!isMainThread){
  for(const [id,map] of workerData)parentPort.postMessage({id,map,...await one(id,map)});
}else{
  mkdirSync(out,{recursive:true});
  if(saveLogs)mkdirSync(parts,{recursive:true});
  const count=Number(process.env.DISTRICT_WORKERS||3);
  if(!Number.isInteger(count)||count<1||count>8)throw Error("Expected 1..8 workers");
  const jobs=protocol.profiles.flatMap(id=>maps.map(n=>[id,n]));
  const results=new Map();
  await Promise.all(Array.from({length:count},(_,i)=>new Promise((ok,bad)=>{
    const worker=new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,n)=>n%count===i)});
    worker.on("error",bad);
    worker.on("exit",code=>code?bad(Error("Worker failed: "+code)):ok());
    worker.on("message",m=>{
      results.set([m.id,m.map].join(),m);
      console.log(m.id,m.map,results.size+"/"+jobs.length,m.rows.length);
    });
  })));
  const items=jobs.map(p=>results.get(p.join()));
  const rows=items.flatMap(r=>r.rows);
  const keys=Object.keys(rows[0]);
  const csv=resolve(out,"episodes.csv");
  const fmt=v=>typeof v==="number"?Number(v.toFixed(7)):v;
  writeFileSync(csv,[keys.join(","),...rows.map(r=>keys.map(k=>fmt(r[k])).join(","))].join("\n")+"\n");
  const files=["district-protocol.json","district-trials.mjs","district-eval.mjs","districts.mjs","scene.mjs",
    "dynamics.mjs","session.mjs","navigator.mjs","../world.mjs","../../docs/city/lanes.json"];
  const weightsPath=family==="base"?resolve(weights,"selection.json"):resolve(report,"local","selection.json");
  json(resolve(out,"tasks.json"),items.flatMap(r=>r.tasks));
  const manifest={family,maps,episodes:rows.length,selection:checksum(weightsPath),perTask:groups.length,table:checksum(csv),
    tasks:checksum(resolve(out,"tasks.json")),models:groups.map(([mode,a])=>[mode,a?.seed||0,a?.steps||0]),
    logs:Object.fromEntries(items.flatMap(r=>r.contacts)),sources:Object.fromEntries(files.map(n=>[n,checksum(resolve(dir,n))]))};
  json(resolve(out,"manifest.json"),manifest);
  for(const [mode,group] of Object.entries(Object.groupBy(rows,r=>r.mode))){
    const n=end=>group.filter(r=>r.end===end).length;
    console.log(mode,group.length,n("arrived"),n("collision"),n("timeout"),n("unreachable"));
  }
}
