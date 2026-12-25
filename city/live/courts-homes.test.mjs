import test from "node:test";
import assert from "node:assert/strict";
import {courts} from "./courts.mjs";
import {denseCourts} from "./courts-plus.mjs";
import {homeCourts,homeFlight} from "./courts-homes.mjs";
import {atGround,margin,valid} from "./scene.mjs";
import {alleyRoute} from "./alleys.mjs";
import {localPolicy} from "./local-model.mjs";
import {distance,norm} from "../world.mjs";

test("residential weave adds collision-backed house passages while preserving connected maps",()=>{
  for(let i=0;i<12;i++){
    const seed=81401+i,base=courts(seed),prior=denseCourts(seed),w=homeCourts(seed);
    assert.equal(w.profile,"homes");
    assert.ok(w.buildings.length>prior.buildings.length,"Residential scene has more building volumes");
    assert.equal(w.originalBuildings,base.buildings.length);
    assert.equal(w.addedBuildings,w.buildings.length-base.buildings.length);
    assert.equal(w.passages.length,w.addedBuildings);
    assert.ok(w.buildings.length>=120&&w.buildings.length<=140);
    assert.ok(w.passages.length>prior.passages.length);
    for(const o of w.solids){
      assert.ok(o.id>=0);
      assert.ok(w.cells.get(Math.floor(o.x/8)+128*Math.floor(o.z/8))?.includes(o));
    }
    for(const passage of w.passages){
      const p=atGround(w,passage.x,passage.z);
      assert.equal(passage.width,3.15);
      assert.ok(valid(w,p,null,1.17));
      assert.ok(margin(w,...p,null)>=1.2);
    }
    const start=atGround(w,-89,0),end=atGround(w,89,0);
    assert.ok(alleyRoute(w,start,end).length>2);
    const copy=homeCourts(seed);
    assert.deepEqual(copy.buildings.map(b=>[b.x,b.z,b.rx,b.rz,b.design,b.variant]),
      w.buildings.map(b=>[b.x,b.z,b.rx,b.rz,b.design,b.variant]));
  }
});

test("PPO accepts a target change during flight and reaches the new house passage",()=>{
  const w=homeCourts(81401),run=homeFlight(w,"guard",localPolicy(238),8,false,8716,false);
  const near=(x,z)=>w.passages.slice().sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
  const first=near(-22,-18),second=near(60,20);
  assert.notDeepEqual([first.x,first.z],[second.x,second.z]);
  assert.ok(run.setGoal(first.x,first.z,"manual-test"));
  for(let i=0;i<45;i++)run.tick();
  assert.equal(run.s.status,"flying");
  const before=run.s.time,frame=run.s.frame;
  assert.ok(run.setGoal(second.x,second.z,"manual-test"));
  assert.ok(run.s.time>=before);
  assert.ok(run.s.frame>=frame);
  for(let i=0;i<90*60&&run.s.status==="flying";i++)run.tick();
  assert.equal(run.s.status,"arrived");
  assert.equal(run.collisions,0);
  assert.ok(distance(run.s.p,run.s.goal)<=1.6);
  assert.ok(norm(run.s.v)<=2.5);
  assert.ok(run.s.interventions>0);
});
