// Freeze a controller per seed and a default using validation only.
import {resolve} from "node:path";
import {mkdirSync,readFileSync} from "node:fs";
import {dir,weights,report,json,checksum} from "./models.mjs";
import {loadActor} from "./navigator.mjs";
import cfg from "./local.json" with {type:"json"};
import protocol from "./district-protocol.json" with {type:"json"};
import assert from "node:assert/strict";

const read=path=>JSON.parse(readFileSync(path));
const output=resolve(report,"local");
mkdirSync(output,{recursive:true});
assert.deepEqual(cfg.test_maps,protocol.maps);
assert.deepEqual(cfg.validation_maps,protocol.subgoal_validation);
assert.equal(cfg.test_maps.filter(x=>cfg.validation_maps.includes(x)).length,0);
const rows=cfg.seeds.map(seed=>{
  const folder=resolve(weights,"local","ppo-"+seed);
  const path=resolve(folder,"actor.json"),basePath=resolve(weights,"dense","ppo-"+seed,"actor.json");
  const logs=read(resolve(folder,"training.json"));
  const actor=loadActor(read(path)),base=loadActor(read(basePath));
  assert.equal(logs.at(-1).additional_steps,cfg.budget);
  assert.equal(logs.length,cfg.budget/cfg.interval+1);
  for(const [i,r] of logs.entries()){
    assert.equal(r.source_sha256,checksum(basePath));
    assert.equal(i*cfg.interval,r.additional_steps);
    assert.equal(r.groups.guided.episodes,240);
    assert.equal(r.groups.guard.episodes,240);
    assert.ok(Math.abs(r.score-(.75*r.groups.guided.score+.25*r.groups.guard.score-.42*r.groups.guard.intervention))<1e-9);
  }
  const validation=logs.slice(1).sort((a,b)=>b.score-a.score||a.additional_steps-b.additional_steps)[0];
  assert.equal(actor.seed,seed);
  assert.equal(actor.steps,base.steps+validation.additional_steps);
  assert.equal(actor.noHistory,false);
  console.log(seed,actor.steps,validation.score.toFixed(5),validation.groups.guided.arrived,validation.groups.guard.arrived,
    validation.groups.guard.intervention.toFixed(4));
  return {seed,steps:actor.steps,base:base.steps,sha256:checksum(path),
    policySha256:checksum(resolve(folder,"policy.zip")),validation};
});
const picked=rows.slice().sort((a,b)=>b.validation.score-a.validation.score||a.steps-b.steps||a.seed-b.seed)[0];
json(resolve(output,"models.json"),rows);
json(resolve(output,"selection.json"),{version:cfg.version,defaultSeed:picked.seed,selection:cfg.selection_rule,
  config:checksum(resolve(dir,"local.json")),source:checksum(resolve(dir,"local-select.mjs")),
  validation:cfg.validation_maps,selected:rows.map(({validation,...r})=>({...r,score:validation.score}))});
console.log("Default validation choice",picked.seed,picked.steps);
