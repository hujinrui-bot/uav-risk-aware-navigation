import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {gunzipSync} from "node:zlib";
import {cfg as base,report,dir,checksum,weights,chosen,readSelection} from "./models.mjs";
import {localSelection,localNetwork,localPolicy} from "./local-model.mjs";
import {specialist} from "./specialist.mjs";
import {trial,checkTrial} from "./trial.mjs";
import {tours,tour} from "./tours.mjs";
import {homeTour,homeTourSpec} from "./home-tour.mjs";
import cfg from "./local.json" with {type:"json"};
import protocol from "./district-protocol.json" with {type:"json"};
import {initialSeed} from "./districts.mjs";

const read=(...file)=>JSON.parse(readFileSync(resolve(...file)));
const load=(study,file)=>read(report,study,file);
test("local checkpoints are selected by validation only and are the archived PPO exports",()=>{
  const plan=localSelection();
  assert.equal(plan.version,cfg.version);
  assert.equal(plan.source,checksum(resolve(dir,"local-select.mjs")));
  assert.equal(plan.config,checksum(resolve(dir,"local.json")));
  const ids=[...base.test_maps,...base.validation_maps,...cfg.test_maps,...cfg.validation_maps,
    ...protocol.development,...protocol.profiles.flatMap(id=>Array.from({length:12},(_,j)=>initialSeed(id)+j))];
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(ids.every(n=>n<cfg.map_first||n>=cfg.map_first+cfg.variants));
  assert.deepEqual(cfg.test_maps,protocol.maps);
  assert.equal(plan.selected.length,3);
  assert.equal(plan.defaultSeed,plan.selected.slice().sort((a,b)=>b.score-a.score||a.steps-b.steps||a.seed-b.seed)[0].seed);
  for(const item of plan.selected){
    const root=resolve(weights,"local","ppo-"+item.seed);
    const data=read(root,"training.json"),model=localPolicy(item.seed);
    assert.equal(data.at(-1).additional_steps,cfg.budget);
    assert.equal(data.length,1+cfg.budget/cfg.interval);
    const best=data.slice(1).sort((a,b)=>b.score-a.score||a.additional_steps-b.additional_steps)[0];
    assert.equal(item.score,best.score);
    assert.equal(item.steps,best.additional_steps+item.base);
    assert.equal(model.version,cfg.version);
    assert.equal(model.steps,item.steps);
    assert.equal(checksum(resolve(root,"policy.zip")),item.policySha256);
    const net=localNetwork(item.seed);
    assert.throws(()=>specialist({...net,noHistory:true}));
    assert.throws(()=>specialist({...net,seed:0}));
  }
  assert.throws(()=>localNetwork(-1));
});

test("district task keys, controller rows, interventions and frozen source checksums agree",()=>{
  const n=protocol.maps.length*protocol.profiles.length*protocol.tasks.length*protocol.speeds.length;
  assert.equal(n,600);
  for(const family of ["district","local"]){
    const meta=load(family,"manifest.json"),table=load(family,"index.json");
    const plan=family==="local"?resolve(report,"local","selection.json"):resolve(weights,"selection.json");
    assert.equal(checksum(plan),meta.selection);
    assert.equal(meta.tasks,load("district","manifest.json").tasks);
    assert.equal(checksum(resolve(report,family,"tasks.json")),meta.tasks);
    assert.equal(checksum(resolve(report,family,"episodes.csv")),meta.table);
    for(const [name,digest] of Object.entries(meta.sources))assert.equal(checksum(resolve(dir,name)),digest,name);
    const results=Object.values(table.results);
    assert.equal(results.length,n*(family==="district"?16:7));
    assert.equal(results.length,meta.episodes);
    const edits=JSON.parse(gunzipSync(readFileSync(resolve(report,family,"interventions.json.gz"))));
    assert.equal(edits.records.reduce((n,row)=>n+row.at(-1).length,0),results.reduce((n,row)=>n+row[3],0));
    for(const [mode,[episodes,ok,collisions]] of Object.entries(table.methods)){
      const runs=Object.entries(table.results).filter(([k])=>k.split(".")[4]===mode);
      assert.equal(runs.length,episodes);
      assert.equal(runs.filter(([,r])=>r[0]==="arrived").length/runs.length,ok);
      assert.equal(runs.filter(([,r])=>r[0]==="collision").length/runs.length,collisions);
      assert.equal(Object.values(table.scenes).reduce((n,row)=>n+row[mode][0],0),episodes);
      assert.equal(Object.values(table.speeds).reduce((n,row)=>n+row[mode][0],0),episodes);
    }
  }
});

test("manual and scheduled street trials replay policy actions, not trajectories",()=>{
  const plan=readSelection();
  for(const family of ["district","local"]){
    const archive=load(family,"index.json");
    for(const [i,id] of protocol.profiles.entries())for(const mode of Object.keys(archive.methods)){
      const map=protocol.maps[i],cap=protocol.speeds[(i+1)%3],seed=mode==="geo"?0:protocol.seeds[i%3];
      const actor=mode==="geo"?null:family==="local"?localPolicy(seed):chosen(plan,mode==="blind"?"blind":"ppo",seed);
      for(const name of ["special","switch"]){
        const key=[id,map,name,cap,mode,seed].join(".");
        const expected=archive.results[key];
        const r=trial({profile:"district",id,map,name,cap,mode,seed,key,expected},actor);
        while(r.s.status==="flying")r.tick();
        assert.ok(checkTrial(r,expected),family+" "+key);
        assert.equal(r.invalid,1);
        assert.equal(r.logs.length,r.s.ticks);
        if(actor){
          assert.ok(r.logs.every(d=>d.model.version===actor.version&&d.model.seed===actor.seed));
          for(const d of [r.logs[0],r.logs.at(-1)])assert.deepEqual(actor.infer(d.obs),d.action);
        }
        if(name==="switch"&&r.s.status==="arrived")assert.equal(r.replaced,3);
        if(name==="special"&&id==="tiandi"&&r.s.frame>193)assert.ok(r.s.w.closed);
      }
    }
  }
});

test("uninterrupted tour records use the validation-selected weights and stop on terminal events",()=>{
  const rows=load("tours","results.json"),meta=load("tours","manifest.json");
  assert.equal(meta.results,checksum(resolve(report,"tours","results.json")));
  assert.equal(meta.source,checksum(resolve(dir,"tours.mjs")));
  assert.equal(meta.homeTour,checksum(resolve(dir,"home-tour.mjs")));
  assert.equal(meta.selection,checksum(resolve(report,"local","selection.json")));
  assert.equal(rows.length,(Object.keys(tours).length+1)*cfg.seeds.length);
  for(const r of rows){
    assert.equal(r.requestedFrames,(r.job==="homes"?homeTourSpec:tours[r.job]).seconds*60);
    assert.equal(r.completed,r.frames===r.requestedFrames&&!r.failed);
    assert.equal(r.model.version,cfg.version);
    if(!r.completed||r.model.seed===localSelection().defaultSeed){
      const key=r.job+"-"+r.model.seed+".json.gz";
      const file=resolve(report,"tours",key);
      assert.equal(meta.archives[key],checksum(file));
      const record=JSON.parse(gunzipSync(readFileSync(file)));
      const m=r.job==="homes"?homeTour(localPolicy(r.model.seed)):tour(r.job,localPolicy(r.model.seed));
      while(m.tick()){}
      const s=m.summary();
      assert.equal(s.frames,r.frames);
      assert.equal(s.metres,r.metres);
      assert.equal(s.status,r.status);
      assert.deepEqual(s.targets,record.targets);
      // JSON serializes negative zero as 0. Compare the actual wire format.
      for(const [i,{inferenceMs,...decision}] of s.logs.entries()){
        assert.equal(JSON.stringify(decision),JSON.stringify(record.logs[i]),r.job+" @ "+i);
      }
      assert.equal(s.logs.length,record.logs.length);
    }
  }
});
