// Streaming benchmark. UI/film seeds are never used for held-out statistics.
import {mkdirSync,writeFileSync,createWriteStream} from "node:fs";
import {once} from "node:events";
import {createGzip,gzipSync} from "node:zlib";
import {pipeline} from "node:stream/promises";
import {resolve} from "node:path";
import {cfg,dir,root,report,json,chosen,readSelection,planFile,checksum} from "./models.mjs";
import {makeTask,fly,cases} from "./tasks.mjs";
import {scene} from "./scene.mjs";

const split=process.argv.includes("--dev")?"development":"test";
const extended=process.argv.includes("--additional");
const full=process.argv.includes("--full-logs");
const ids=extended?["tower","plaza","tiandi"]:["tower","han"];
const maps=split==="development"?[31001,31002,31003,31004,31005]:cfg.test_maps;
const out=split==="development"?resolve(root,"runs/fpv/dev"):resolve(report,extended?"additional":"test");
const fullDir=resolve(root,"runs/fpv/decisions",split,extended?"additional":"primary");
mkdirSync(out,{recursive:true});
if(full)mkdirSync(fullDir,{recursive:true});
const plan=readSelection();
const runs=[["geo",null]];
for(const seed of cfg.seeds){
  const actor=chosen(plan,"ppo",seed);
  for(const mode of ["ppo","guided","shield","guard"])runs.push([mode,actor]);
  runs.push(["blind",chosen(plan,"blind",seed)]);
}

function csv(file,rows){
  const keys=Object.keys(rows[0]);
  const lines=rows.map(row=>keys.map(k=>{
    const v=row[k];
    if(typeof v==="number"&&!Number.isFinite(v))throw Error("Non-finite metric "+k);
    if(String(v).includes(","))throw Error("Unexpected CSV delimiter");
    return typeof v==="number"?Number(v.toFixed(7)):v;
  }).join(","));
  writeFileSync(resolve(out,file),[keys.join(","),...lines].join("\n")+"\n");
}

const episodes=[],tasks=[],examples={},interventions=[];
const encode=(k,v)=>typeof v==="number"?Number(v.toFixed(6)):v;
const files=["config.json","scene.mjs","dynamics.mjs","navigator.mjs","tasks.mjs","session.mjs","evaluate.mjs","../world.mjs"];
const manifest={version:cfg.version,split,profile:extended?"field":"benchmark",ids,maps,methods:runs.map(([mode,a])=>[mode,a?.seed??0]),
  selection:checksum(planFile),sources:Object.fromEntries(files.map(file=>[file,checksum(resolve(dir,file))]))};
if(maps.some(map=>cfg.validation_maps.includes(map)||map<30000))throw Error("Map overlap");
for(const id of ids)for(const map of maps) {
  const w=scene(id,map,3,extended?"field":"benchmark");
  const gzip=full?createGzip({level:2}):null;
  const complete=full?pipeline(gzip,createWriteStream(resolve(fullDir,id+"-"+map+".jsonl.gz"))):null;
  for(const name of cases)for(const cap of cfg.speed_caps){
    const task=makeTask(w,name,cap);
    tasks.push(task);
    for(const [mode,actor] of runs){
      const log=[];
      const result=fly(w,task,mode,actor,d=>{
        // Timings are machine dependent, not a deterministic property of a trial.
        delete d.inferenceMs;
        log.push(d);
        if(d.reason)interventions.push([task.key,mode,actor?.seed??0,d.t,d.reason,d.free,d.x,d.raw,d.cmd,d.rawFree,d.safe]);
      });
      episodes.push(result);
      const label=[id,mode,result.cause||"success"].join("-");
      if(!examples[label])examples[label]={task,result,log};
      if(full&&!gzip.write(JSON.stringify({task,result,log})+"\n"))await once(gzip,"drain");
    }
  }
  if(full){gzip.end();await complete}
  console.log(id,map,episodes.length,"episodes,",interventions.length,"interventions");
}
csv("episodes.csv",episodes);
const failures=episodes.filter(row=>row.end!=="arrived");
if(failures.length)csv("failures.csv",failures);
json(resolve(out,"tasks.json"),tasks);
writeFileSync(resolve(out,"examples.json.gz"),gzipSync(JSON.stringify(examples,encode)));
writeFileSync(resolve(out,"interventions.json.gz"),gzipSync(JSON.stringify({
  columns:["task","mode","seed","time","reason","selectedForecast","position","requested","executed","rawForecast","required"],records:interventions},encode)));
manifest.nTasks=tasks.length;manifest.nEpisodes=episodes.length;
manifest.invalidRejections=episodes.length;
manifest.files=Object.fromEntries(["tasks.json","episodes.csv","examples.json.gz","interventions.json.gz"].map(f=>[f,checksum(resolve(out,f))]));
json(resolve(out,"manifest.json"),manifest);
for(const [group,data] of Object.entries(Object.groupBy(episodes,r=>r.mode))){
  const count=status=>data.filter(r=>r.end===status).length;
  console.log(group,data.length,count("arrived"),count("collision"),count("timeout"),count("unreachable"));
}
