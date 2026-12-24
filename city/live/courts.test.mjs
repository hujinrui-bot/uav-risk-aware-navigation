import test from "node:test";
import assert from "node:assert/strict";
import {courts,courtFlight} from "./courts.mjs";
import {alleyRoute} from "./alleys.mjs";
import {localPolicy} from "./local-model.mjs";
import {context,lookahead,probe} from "./ahead.mjs";
import {valid,margin,atGround,moving,objectDistance} from "./scene.mjs";
import {decide} from "./navigator.mjs";
import {integrate} from "./dynamics.mjs";
import {random} from "../world.mjs";
import cfg from "./ahead.json" with {type:"json"};

test("no map overlap between housing train, validation, testing and free flight",()=>{
  const ids=[...Array.from({length:cfg.variants},(_,i)=>cfg.start+i),...cfg.validation,...cfg.test,
    ...Array.from({length:12},(_,i)=>80601+i)];
  assert.equal(ids.length,new Set(ids).size);
});
test("staggered courts: connected endpoints, clearance, disjoint traffic, reproducibility",()=>{
  const plans=new Set(),minimum=[];
  for(let i=0;i<12;i++){
    const w=courts(80601+i),q=courts(80601+i);
    const layout=world=>JSON.stringify(world.buildings.map(({x,z,rx,rz,design})=>[x,z,rx,rz,design]));
    assert.equal(layout(w),layout(q));
    plans.add(layout(w));
    assert.ok(w.buildings.length>=45&&w.trees.length>=6&&w.movers.length>=7);
    for(const mover of w.movers){
      for(let t=0;t<120;t++){
        const a=moving(w,mover,t*.5);
        const radius=Math.hypot(a.rx,a.rz);
        for(const b of w.solids){
          if(Math.abs(b.x-a.x)>b.rx+radius||Math.abs(b.z-a.z)>b.rz+radius)continue;
          for(let h=-a.ry;h<=a.ry;h+=.38){
            assert.ok(objectDistance(b,a.x,h+a.y,a.z)>radius,JSON.stringify([i,a.id,b.id,t]));
          }
        }
      }
    }
    const run=courtFlight(w,"guard",localPolicy(),8);
    const {s}=run;
    assert.ok(valid(w,s.goal,0)&&valid(w,s.p,0));
    const path=alleyRoute(w,s.p,s.goal);
    assert.ok(path.length>3);
    const low=Math.min(...path.map(p=>margin(w,...p,null)));
    minimum.push(low);
    assert.ok(low>.38);
    for(const b of w.buildings)assert.ok(!valid(w,atGround(w,b.x,b.z)));
  }
  assert.equal(plans.size,12);
  console.log("route knot reserve (metres)",Math.min(...minimum),Math.max(...minimum));
});

test("extra observations do not choose or issue motor commands and predict the original guard's clearance",()=>{
  const w=courts(),run=courtFlight(w,"guard",localPolicy(),11,false,117),s=run.s;
  const rng=random(9378);
  const actor={infer:obs=>{
    const before=[...s.p,...s.a,...s.v,...s.command,s.ticks,s.frame];
    const out=lookahead(s,obs);
    assert.equal(out.length,96);
    assert.deepEqual(Array.from(out.subarray(0,72)),Array.from(obs));
    assert.ok(out.every(Number.isFinite));
    assert.deepEqual([...s.p,...s.a,...s.v,...s.command,s.ticks,s.frame],before);
    return [.96,(rng()-.5)*.56,(rng()-.5)*.39];
  }};
  let narrow=0;
  for(let i=0;i<153;i++){
    if(s.status!=="flying")break;
    // Use the original mode, replacing only the learnable actor.
    if(!s.path){s.path=alleyRoute(w,s.p,s.goal);s.pathId=s.goalId;s.pointer=0;s.plannedAt=0}
    const d=decide(s,"guard",actor);
    const {steps,safe}=context(s);
    assert.equal(d.safe,safe);
    const expected=probe(s,d.raw,steps);
    assert.ok(Math.abs(expected-d.rawFree)<1e-5);
    if(d.rawFree<1)narrow++;
    for(let j=0;j<6&&s.status==="flying";j++)integrate(s);
  }
  assert.ok(narrow>=2);
});
