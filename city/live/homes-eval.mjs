import {mkdirSync,writeFileSync,existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {homeCourts} from "./courts-homes.mjs";
import {housingTask,housingScore,housingTotals} from "./ahead-trials.mjs";
import {localPolicy} from "./local-model.mjs";
import {root,report,dir,json,checksum} from "./models.mjs";
import cfg from "./homes-protocol.json" with {type:"json"};

const smoke=process.argv.includes("--smoke"),resume=process.argv.includes("--resume");
const maps=smoke?cfg.maps.slice(0,2):cfg.maps;
const cases=smoke?cfg.cases.slice(0,1):cfg.cases;
const caps=smoke?cfg.caps.slice(0,1):cfg.caps;
const folder=resolve(root,smoke?"runs/fpv/homes-pilot2":"runs/fpv/homes-evaluation");
const output=resolve(report,"homes");
const methods=[{name:"geo",mode:"geo",seed:0,actor:null}];
for(const seed of cfg.seeds){
  const actor=localPolicy(seed);
  methods.push({name:"ppo",mode:"ppo",seed,actor});
  methods.push({name:"local-guided",mode:"guided",seed,actor});
  methods.push({name:"local-guard",mode:"guard",seed,actor});
}
const sources=["homes-protocol.json","homes-eval.mjs","courts-homes.mjs","courts-plus.mjs","courts.mjs",
  "ahead-trials.mjs","district-trials.mjs","districts.mjs","alleys.mjs","scene.mjs","dynamics.mjs",
  "session.mjs","navigator.mjs","local-model.mjs","local.json","../world.mjs"];
const manifest={config:checksum(resolve(dir,"homes-protocol.json")),maps,cases,caps,
  models:methods.map(({name,mode,seed,actor})=>({name,mode,seed,version:actor?.version??"none",steps:actor?.steps??0})),
  sources:Object.fromEntries(sources.map(path=>[path,checksum(resolve(dir,path))]))};
const lock=resolve(folder,"manifest.json"),signature=JSON.stringify(manifest);
mkdirSync(folder,{recursive:true});
if(existsSync(lock))assert.equal(JSON.stringify(JSON.parse(readFileSync(lock))),signature,"Resume manifest mismatch");
else json(lock,manifest);
const fileFor=key=>resolve(folder,key+".json"),records=[];
for(const map of maps){
  const w=homeCourts(map);
  for(const name of cases)for(const cap of caps){
    const task=housingTask(w,name,cap);
    for(const method of methods){
      const key=[map,name,cap,method.name,method.seed].join(".");
      let row;
      if(resume&&existsSync(fileFor(key)))row=JSON.parse(readFileSync(fileFor(key)));
      else{
        const {result}=housingScore(w,task,method.mode,method.actor,false,false);
        row={...result,scene:"homes",layoutType:w.layoutType,buildings:w.buildings.length,
          baseBuildings:w.originalBuildings,addedBuildings:w.addedBuildings,passages:w.passages.length,
          method:method.name,seed:method.seed,steps:method.actor?.steps??0};
        assert.equal(row.invalid,1,"The expected invalid-target rejection check should execute once");
        assert.equal(Boolean(row.hit),row.status==="collision");
        if(row.status==="arrived")assert.ok(row.remaining<=1.60001);
        json(fileFor(key),row);
      }
      records.push(row);
    }
  }
  console.log(smoke?"pilot":"evaluation",map,records.length);
}
const expected=maps.length*cases.length*caps.length*methods.length;
assert.equal(records.length,expected);
const names=[...new Set(methods.map(m=>m.name))];
const rollup=rows=>Object.fromEntries(names.map(name=>{
  const group=rows.filter(r=>r.method===name);
  if(!group.length)return [name,null];
  const total=housingTotals(group);
  return [name,{...total,successRate:total.arrived/total.n,seedCount:new Set(group.map(r=>r.seed).filter(Boolean)).size}];
}));
const byCase=Object.fromEntries(cases.map(name=>[name,rollup(records.filter(r=>r.name===name))]));
const byCap=Object.fromEntries(caps.map(cap=>[String(cap),rollup(records.filter(r=>r.cap===cap))]));
function rate(rows){return rows.filter(r=>r.status==="arrived").length/Math.max(1,rows.length)}
function paired(method){
  const deltas=maps.map(map=>{
    const a=records.filter(r=>r.map===map&&r.method==="geo");
    const b=records.filter(r=>r.map===map&&r.method===method);
    return rate(b)-rate(a);
  });
  const point=deltas.reduce((a,b)=>a+b,0)/deltas.length;
  let state=cfg.bootstrap.seed>>>0;
  const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296};
  const boot=[];
  for(let i=0;i<cfg.bootstrap.draws;i++){
    let sum=0;
    for(let j=0;j<deltas.length;j++)sum+=deltas[Math.floor(random()*deltas.length)];
    boot.push(sum/deltas.length);
  }
  boot.sort((a,b)=>a-b);
  return {episodesPerMap:cases.length*caps.length,differenceVsGeo:point,
    CI95MapBootstrap:[boot[Math.floor(.025*boot.length)],boot[Math.floor(.975*boot.length)]]};
}
const pairedDifferences=Object.fromEntries(names.filter(n=>n!=="geo").map(n=>[n,paired(n)]));
const result={n:records.length,mapCount:maps.length,cases,caps,methods:rollup(records),byCase,byCap,pairedDifferences,
  caveat:"Synthetic local coordinates. Each method uses the same task generator. The geometric controller has no learned actor. PPO, route guidance, and the guard are separate rows. Map-cluster intervals summarize this finite generated task distribution and do not establish real-world performance."};
if(!smoke){
  mkdirSync(output,{recursive:true});
  json(resolve(output,"results.json"),result);
  const keys=Object.keys(records[0]);
  const csv=[keys.join(","),...records.map(row=>keys.map(key=>JSON.stringify(row[key]??"")).join(","))].join("\n")+"\n";
  writeFileSync(resolve(output,"episodes.csv"),csv);
  manifest.outputs={results:checksum(resolve(output,"results.json")),episodes:checksum(resolve(output,"episodes.csv"))};
  json(resolve(output,"manifest.json"),manifest);
}
console.log(JSON.stringify(result.methods,null,2));
