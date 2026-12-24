import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {cfg,report,chosen,readSelection,checksum,dir,planFile} from "./models.mjs";
import {trial,checkTrial} from "./trial.mjs";
import {scene,atGround,margin,objectDistance,moving,BODY,zones} from "./scene.mjs";
import {session,snapshot} from "./session.mjs";
import {makeTask,fly,cases} from "./tasks.mjs";
import {vehicle} from "./vehicles.mjs";
import {Box3} from "three";

const plan=readSelection();
const parse=path=>JSON.parse(readFileSync(path));
const models=Object.fromEntries(plan.selected.map(item=>[item.family+item.seed,chosen(plan,item.family,item.seed)]));
const actor=models["ppo"+plan.default.seed];

test("training, validation, held-out, and exhibition seeds are disjoint",()=>{
  const train=new Set();
  for(let i=0;i<5;i++)for(let j=1;j<=56;j++)train.add(1000+i*100+j);
  const other=[...cfg.validation_maps,...cfg.test_maps,...Object.values(zones).map(a=>a.seed)];
  assert.ok(other.every(n=>!train.has(n)));
  assert.equal(other.length,new Set(other).size);
  assert.equal(plan.selected.length,6);
  for(const seed of cfg.seeds)for(const family of ["ppo","blind"]){
    assert.ok(models[family+seed].steps>0);
    assert.equal(models[family+seed].noHistory,family==="blind");
  }
  assert.throws(()=>actor.infer(Array(72).fill(NaN)));
  assert.throws(()=>actor.infer(Array(71).fill(0)));
});

test("opposite lateral velocities produce different real actions",()=>{
  const w=scene("han"),run=session(w,"ppo",actor);
  for(let i=0;i<80;i++)run.tick();
  const last=run.logs.at(-1);
  assert.equal(last.obs.length,72);
  assert.deepEqual(actor.infer(last.obs),last.action);
  const obs=Float32Array.from(last.obs);
  obs[3]=.64;
  const second=actor.infer(obs);
  obs[3]=-.64;
  assert.notDeepEqual(second,actor.infer(obs));
  assert.deepEqual(last.raw,last.cmd);
  const copy=snapshot(run);
  assert.ok(copy.model.version===cfg.version&&copy.logs.length===copy.decisions);
});

test("a full flight and its live simulation use the same state transitions",()=>{
  for(const mode of ["geo","guard","shield","ppo","guided","blind"]){
    const world=scene("han",31003);
    const task=makeTask(world,"cross",8);
    const policy=mode==="geo"?null:mode==="blind"?models["blind"+actor.seed]:actor;
    const expected=fly(world,task,mode,policy);
    const r=trial({id:"han",map:31003,profile:"benchmark",cap:8,name:"cross",mode},policy);
    while(r.s.status==="flying")r.tick();
    assert.ok(checkTrial(r,[expected.end,expected.elapsed,expected.minFree,expected.interventions]));
    assert.equal(r.s.distance,expected.path);
    assert.equal(r.replaced,expected.changed);
    assert.equal(r.invalid,1);
    assert.ok(r.logs.every(d=>d.mode===mode));
  }
});

test("manual control cancels future scheduled changes without moving the aircraft",()=>{
  const r=trial({id:"han",map:31003,profile:"benchmark",cap:8,name:"cross",mode:"guard"},actor);
  for(let i=0;i<47;i++)r.tick();
  const before=[...r.s.p,...r.s.v,r.s.time,r.s.frame];
  assert.ok(r.setGoal(88,0));
  r.release();
  assert.deepEqual([...r.s.p,...r.s.v,r.s.time,r.s.frame],before);
  for(let i=0;i<120;i++)r.tick();
  assert.equal(r.s.goalId,2);
  assert.equal(r.s.goal[0],88);
});

test("vehicle bodies, roofs and rotors fit in collision boxes",()=>{
  const w=scene("han");
  for(const o of [...w.cars,...w.movers]){
    const obj=vehicle(o);
    if(o.kind==="traffic")obj.rotation.y=-Math.PI/2;
    const b=new Box3().setFromObject(obj,true);
    const tol=.035;
    assert.ok(Math.max(Math.abs(b.min.x),Math.abs(b.max.x))<=o.rx+tol);
    assert.ok(Math.max(Math.abs(b.min.z),Math.abs(b.max.z))<=o.rz+tol);
    assert.ok(Math.max(Math.abs(b.min.y),Math.abs(b.max.y))<=o.ry+tol);
  }
});

test("spatial broad phase agrees with exhaustive minimum around probable contact",()=>{
  for(const id of Object.keys(zones)){
    const w=scene(id);
    for(let i=0;i<120;i++){
      const p=atGround(w,97*Math.sin(i*3.731),55*Math.cos(i*.979),.5+(i%15)*.45);
      const d=margin(w,...p,i/9);
      let expected=Math.min(4+BODY,.5+(i%15)*.45,7.8-.5-(i%15)*.45,100-Math.abs(p[0]),60-Math.abs(p[2]));
      for(const o of w.solids)expected=Math.min(expected,objectDistance(o,...p));
      for(const o of w.movers)expected=Math.min(expected,objectDistance(moving(w,o,i/9),...p));
      if(expected<1)assert.ok(Math.abs(d-expected+BODY)<1e-7,id+" "+[i,d,expected-BODY]);
      assert.equal(d<=0,expected<=BODY);
    }
  }
});

test("independent tables and frozen sources still match the manifest",()=>{
  for(const split of ["test","additional"]){
    const folder=resolve(report,split);
    const meta=parse(resolve(folder,"manifest.json"));
    for(const [path,digest] of Object.entries(meta.files))assert.equal(checksum(resolve(folder,path)),digest,path);
    for(const [path,digest] of Object.entries(meta.sources))assert.equal(checksum(resolve(dir,path)),digest,path);
    assert.equal(checksum(planFile),meta.selection);
    const results=parse(resolve(folder,"index.json")).results;
    assert.equal(Object.keys(results).length,meta.nEpisodes);
    assert.equal(meta.nEpisodes,meta.ids.length*cfg.test_maps.length*cases.length*cfg.speed_caps.length*16);
    for(const [id,map,name,cap,mode,seed] of split==="test"?
      [["han",41009,"cross",5,"shield",359],["han",41001,"direct",5,"shield",117],["tower",41001,"reverse",11,"ppo",117]]:
      [["tower",41002,"encounter",8,"guard",117],["tiandi",41010,"cross",5,"blind",238]]){
      const r=trial({id,map,profile:meta.profile,cap,name,mode},models[(mode==="blind"?"blind":"ppo")+seed]);
      while(r.s.status==="flying")r.tick();
      assert.ok(checkTrial(r,results[[id,map,name,cap,mode,seed].join(".")]));
    }
  }
});
