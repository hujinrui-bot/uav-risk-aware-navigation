import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {dir,report,json,checksum,weights} from "./models.mjs";
import {localSelection} from "./local-model.mjs";
import cfg from "./ahead.json" with {type:"json"};
import {aheadActor} from "./ahead.mjs";

const path=resolve(report,"ahead");
const read=file=>JSON.parse(readFileSync(file));
export const aheadPlan=()=>read(resolve(path,"selection.json"));
const base=seed=>resolve(weights,"ahead","ppo-"+seed);

export function aheadNetwork(seed){
  const plan=aheadPlan();
  const target=plan.selected.find(a=>a.seed===(seed??plan.defaultSeed));
  if(!target)throw Error("Missing ahead checkpoint");
  const file=resolve(base(target.seed),"actor.json");
  assert.equal(checksum(file),target.sha256);
  const net=read(file);
  assert.equal(net.seed,target.seed);assert.equal(net.steps,target.steps);
  return net;
}
export const aheadPolicy=seed=>aheadActor(aheadNetwork(seed));

export function selectAhead(){
  const selected=cfg.seeds.map(seed=>{
    const folder=base(seed),history=resolve(folder,"training.json");
    const actor=resolve(folder,"actor.json"),model=resolve(folder,"policy.zip");
    const parent=localSelection().selected.find(r=>r.seed===seed);
    const rows=read(history);
    assert.equal(rows.length,cfg.budget/cfg.interval+1);
    for(const [i,r] of rows.entries()){
      assert.equal(r.extra,cfg.interval*i);assert.equal(r.steps,parent.steps+r.extra);
      assert.equal(r.source,parent.policySha256);
      const {guided,guard,score}=r.validation;
      for(const summary of [guided,guard]){
        assert.equal(summary.n,cfg.layouts.length*cfg.validation.length*cfg.checks.length*cfg.caps.length);
        assert.equal(summary.n,summary.arrived+summary.collision+summary.timeout+summary.unreachable);
        assert.equal(summary.invalid,summary.n);
      }
      const gain=t=>(t.arrived-.75*t.collision)/t.n;
      assert.ok(Math.abs(score-(.62*gain(guided)+.38*gain(guard)-.52*guard.editRate+
        .022*(guard.meanSpeed??0)*guard.arrived/guard.n))<1e-10);
    }
    const best=rows.slice(1).sort((a,b)=>b.validation.score-a.validation.score||a.extra-b.extra)[0];
    assert.equal(checksum(actor),best.sha256);assert.equal(checksum(model),best.policySha256);
    const net=aheadActor(read(actor));
    assert.equal(net.steps,best.steps);assert.equal(net.seed,seed);
    return {seed,steps:net.steps,sha256:best.sha256,policySha256:best.policySha256,
      source:best.source,additional:best.extra,training:checksum(history),score:best.validation.score};
  });
  const top=selected.slice().sort((a,b)=>b.score-a.score||a.steps-b.steps||a.seed-b.seed)[0];
  const result={version:cfg.version,defaultSeed:top.seed,selection:cfg.selection,
    validation:cfg.validation,selected,config:checksum(resolve(dir,"ahead.json")),source:checksum(resolve(dir,"ahead-model.mjs"))};
  mkdirSync(path,{recursive:true});json(resolve(path,"selection.json"),result);
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(selectAhead());
