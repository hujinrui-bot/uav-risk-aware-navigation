import test from "node:test";
import assert from "node:assert/strict";
import {courts} from "./courts.mjs";
import {denseCourts} from "./courts-plus.mjs";
import {atGround,margin,valid} from "./scene.mjs";
import {alleyRoute} from "./alleys.mjs";
import {denseFlight} from "./courts-plus.mjs";
import {localPolicy} from "./local-model.mjs";
import {distance,norm} from "../world.mjs";

test("denser housing opens exactly collision-backed alleys without changing baseline layouts",()=>{
  for(let i=0;i<12;i++){
    const seed=80621+i,base=courts(seed),before=base.buildings.length,w=denseCourts(seed);
    assert.equal(base.buildings.length,before);
    assert.equal(w.originalBuildings,before);
    assert.ok(w.buildings.length>before);
    assert.equal(w.addedBuildings,w.buildings.length-before);
    assert.equal(w.passages.length,w.addedBuildings);
    assert.ok(w.buildings.length>=97&&w.buildings.length<=120);
    assert.ok(w.passages.every(p=>p.span>0&&p.y>=4.5&&p.width===3.15));
    for(const s of w.solids){
      assert.ok(s.id>=0&&w.cells.get(Math.floor(s.x/8)+128*Math.floor(s.z/8))?.includes(s));
    }
    for(const passage of w.passages){
      const p=atGround(w,passage.x,passage.z);
      assert.ok(valid(w,p,null,1.17),"New through-lane is selectable as a goal");
      assert.ok(margin(w,...p,null)>=1.2,"Body has clearance inside new lane");
    }
    const start=atGround(w,-89,0),end=atGround(w,89,0);
    assert.ok(alleyRoute(w,start,end).length>2,"Seeded initial mission is connected");
    const p=w.passages[i%w.passages.length];
    assert.ok(alleyRoute(w,start,atGround(w,p.x,p.z)).length>1);
    const copy=denseCourts(seed);
    assert.deepEqual(copy.buildings.map(b=>[b.x,b.z,b.rx,b.rz,b.design,b.variant]),
      w.buildings.map(b=>[b.x,b.z,b.rx,b.rz,b.design,b.variant]));
  }
});

test("PPO can accept and reach a user-selected gap between the denser houses",()=>{
  const w=denseCourts(80621),run=denseFlight(w,"guard",localPolicy(238),5,false,778,false);
  const target=w.passages[0];
  assert.ok(run.setGoal(target.x,target.z,"manual-test"));
  for(let i=0;i<90*60&&run.s.status==="flying";i++)run.tick();
  assert.equal(run.s.status,"arrived");
  assert.equal(run.collisions,0);
  assert.ok(distance(run.s.p,run.s.goal)<=1.6);
  assert.ok(norm(run.s.v)<=2.5);
  assert.ok(run.s.ticks>0);
});
