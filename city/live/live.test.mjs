import assert from "node:assert/strict";
import test from "node:test";
import {scene,zones,valid,ground,margin,atGround,moving,objectDistance,BODY,sampleGoal} from "./scene.mjs";
import {createState,issue,integrate,step,observe,desired,retarget,OBS} from "./dynamics.mjs";
import {distance,norm,mix3} from "../world.mjs";
import {advance,loadActor} from "./navigator.mjs";
import {projection} from "./projection.mjs";

test("trunk, oblique branch, crown, street furnishings and moving actors have real solids",()=>{
  const w=scene("tower");
  for(const tree of w.trees)for(const o of tree.parts){
    const p=o.type==="limb"?mix3(o.a,o.b,.53):[o.x,o.y,o.z];
    assert.ok(objectDistance(o,...p)<0);
    assert.ok(margin(w,...p,null)<-BODY);
  }
  const street=scene("han");
  for(const kind of ["lamp","car","building"]){
    const o=street.solids.find(o=>o.kind===kind);
    assert.ok(margin(street,o.x,o.y,o.z,null)<0);
  }
  for(const o of street.movers) {
    const a=moving(street,o,1.25),b=moving(street,o,1.5);
    assert.notEqual(a.x+a.z,b.x+b.z);
    assert.ok(margin(street,a.x,a.y,a.z,1.25)<0);
  }
});
test("reversal preserves momentum; a goal does not reset the clock or hidden sensor state",()=>{
  const w=scene("tower",902,0);
  const s=createState(w,atGround(w,-88,0),atGround(w,70,0),11,17);
  for(let i=0;i<5;i++){observe(s);step(s,desired(s,[1,0,0]))}
  const before=JSON.stringify([s.p,s.v,s.a,s.time,s.history.size,s.yaw,s.ticks]);
  assert.ok(retarget(s,-92,0));
  assert.equal(before,JSON.stringify([s.p,s.v,s.a,s.time,s.history.size,s.yaw,s.ticks]));
  const obs=observe(s);
  assert.equal(obs.length,OBS);
  assert.ok(obs.every(Number.isFinite));
  assert.ok(obs[2]<0);
  issue(s,desired(s,[1,0,0]));
  integrate(s);
  assert.ok(s.v[0]>0);
  assert.ok(Math.abs(s.rate)<=2.6);
  assert.ok(Math.hypot(s.a[0],s.a[2])<=s.maxAccel+.001);
});
test("invalid map input leaves the active goal alone; collision ends the trial",()=>{
  const w=scene("han"),s=createState(w,atGround(w,-89,0),atGround(w,87,0),8,17);
  const init=s.goal.slice();
  for(const [x,z] of [[Infinity,0],[NaN,0],[0,110],[w.buildings[0].x,w.buildings[0].z]]){
    assert.equal(retarget(s,x,z),false);
    assert.deepEqual(s.goal,init);
  }
  const building=w.buildings[0];
  s.p=atGround(w,building.x,building.z);
  integrate(s);
  assert.equal(s.status,"collision");
  assert.equal(s.collision.kind,"building");
  assert.equal(retarget(s,-89,0),false);
});
test("passing through the goal at speed does not count as arrival",()=>{
  const w=scene("han"),p=atGround(w,-89,0),s=createState(w,p,p,11,12);
  s.v=[7,0,0];
  integrate(s);
  assert.equal(s.status,"flying");
  s.v=[.3,0,0];integrate(s);
  assert.equal(s.status,"arrived");
});
test("map clicks invert the actual viewport transform at every zoom",()=>{
  for(const zoom of [1,1.7,4,6]){
    const projection0=projection(488,333,zoom,-32,15);
    for(const p of [[-85,0],[13,19],[95,-51]]){
      const q=projection0.toWorld(...projection0.toMap(...p));
      assert.ok(Math.hypot(p[0]-q[0],p[1]-q[1])<1e-8);
    }
  }
});
test("next policy tick consumes the replacement goal with no reset",()=>{
  const w=scene("tower"),s=createState(w,atGround(w,-89,0),atGround(w,89,0),8,6);
  for(let i=0;i<121;i++)advance(s,"geo");
  const a=s.p.slice(),n=s.ticks,prev=s.time;
  assert.ok(retarget(s,-89,0));
  for(let i=0;i<6;i++)advance(s,"geo");
  assert.equal(s.ticks,n+1);
  assert.equal(s.decision.goal,2);
  assert.ok(s.time>prev&&distance(a,s.p)<1.3);
  while(s.status==="flying"&&s.time<25)advance(s,"geo");
  assert.equal(s.status,"arrived");
  assert.ok(s.minFree>0);
});
test("malformed weights cannot be silently used",()=>{
  assert.throws(()=>loadActor({layers:[],version:"fpv-3"}));
  assert.throws(()=>loadActor({layers:[{w:[[1,2]],b:[0]}]}));
});
test("a missed random sample falls back to the same valid annulus",()=>{
  const w=scene("han",1005,0),origin=atGround(w,91,-48);
  const p=sampleGoal(w,()=>0,origin,7,28,0);
  assert.ok(valid(w,p,0,1.65));
  const d=Math.hypot(origin[0]-p[0],origin[2]-p[2]);
  assert.ok(d>=7&&d<=28);
  assert.throws(()=>sampleGoal(w,()=>0,origin,250,251));
});
test("moving obstacles have space for their own volumes throughout a full traversal",()=>{
  for(const id of Object.keys(zones))for(const seed of [zones[id].seed,1350,1353,21001,21002]){
    const w=scene(id,seed);
    for(const o of w.movers)for(let i=0;i<=250;i++){
      const m=moving(w,o,(Math.PI*(i/250-.5)-o.phase)/o.omega);
      const d=margin(w,m.x,m.y,m.z,null)+BODY;
      assert.ok(d>=(o.kind==="drone"?1.14:1.19),id+" "+seed+" "+o.id+" "+d);
      if(o.kind==="drone")for(const road of w.movers.filter(a=>a.kind==="traffic")){
        if(Math.abs(road.a[0]-m.x)<road.rx+m.rx) assert.ok(m.y-m.ry>3.27);
      }
    }
  }
});
