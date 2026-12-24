import test from "node:test";
import assert from "node:assert/strict";
import {Box3,Vector3,Matrix4} from "three";
import {distance} from "../world.mjs";
import {district,districtSession,venues,initialSeed,bank} from "./districts.mjs";
import {challenge,districtTrial,scoreDistrict} from "./district-trials.mjs";
import {chosen,readSelection} from "./models.mjs";
import {margin,atGround,valid,moving,objectDistance} from "./scene.mjs";
import {guideRoute} from "./navigator.mjs";
import {walker} from "./walkers.mjs";
import {projection} from "./projection.mjs";
import {planting} from "./beds.mjs";

test("street planting stays inside its simulated collision envelope",()=>{
  for(const id of ["lanes","tiandi","han","plaza"]){
    const w=district(id);
    for(const o of w.solids.filter(o=>o.kind==="planter")){
      const g=planting([o],w.seed,2);
      assert.ok(g.attributes.position.count>200);
      g.computeBoundingBox();
      for(const k of ["x","y","z"]){
        assert.ok(g.boundingBox.min[k]>=o[k]-o["r"+k]-.001);
        assert.ok(g.boundingBox.max[k]<=o[k]+o["r"+k]+.001);
      }
      assert.ok(g.attributes.normal.array.every(Number.isFinite));
    }
  }
});

const actor=chosen(readSelection(),"ppo",117);
test("all sixty selectable scenes use the same metric coordinates and have a clear entrance/exit",()=>{
  const keys=new Set();
  for(const id of Object.keys(venues))for(let j=0;j<12;j++){
    const seed=initialSeed(id)+j,w=district(id,seed);
    const r=districtSession(w,"guard",actor,11,1024,false);
    const {s}=r;
    assert.equal(w.profile,"district");
    assert.ok(valid(w,s.p,0)&&valid(w,s.goal,0));
    assert.ok(!keys.has(w.seed));keys.add(w.seed);
    assert.ok(guideRoute(w,s.p,s.goal).length>1,id+" "+seed);
    const m=projection(441,288,1.8,31,-14);
    for(const [x,,z] of [s.p,s.goal]){
      const [a,b]=m.toWorld(...m.toMap(x,z));
      assert.ok(Math.hypot(x-a,z-b)<1e-9);
    }
    for(const o of w.solids)assert.ok([o.rx,o.ry,o.rz,o.x,o.z,o.y].every(Number.isFinite));
    if(id==="lanes"){
      assert.ok(w.buildings.length>=60);
      for(const p of w.passages){
        const center=atGround(w,p.x,p.z);
        assert.ok(margin(w,...center,null)>1.1);
        assert.ok(margin(w,p.x,p.y+.1,p.z,null)<0);
      }
    }
    if(w.river)assert.ok(w.movers.some(a=>a.kind==="pedestrian")&&bank(w,0)<-26);
    if(id==="tower")for(const item of ["stump","boulder","log","tree"])assert.ok(w.solids.some(o=>o.kind===item));
    if(id==="plaza")assert.ok(margin(w,...atGround(w,0,0),null)<0);
  }
});

test("layout changes apply on the next control tick, with neither a hidden reset nor a new target",()=>{
  const w=district("tiandi");
  const r=districtSession(w,"guard",actor),{s}=r;
  for(let j=0;j<193;j++)r.tick();
  const prior=s.path,serial=s.goalId,before=[...s.p,...s.v,s.frame,s.time,s.ticks,...s.goal,...s.a];
  assert.ok(r.toggleGate().ok);
  assert.ok(s.w.closed);
  assert.equal(s.path,null);
  assert.deepEqual([...s.p,...s.v,s.frame,s.time,s.ticks,...s.goal,...s.a],before);
  assert.ok(!r.setGoal(w.gate.x,0));
  for(let j=0;j<6;j++)r.tick();
  assert.equal(s.goalId,serial);
  assert.ok(s.path&&s.path!==prior);
  assert.ok(s.path.every(p=>objectDistance(s.w.barrier,...p)>.34));
  assert.ok(r.toggleGate().ok);
  assert.ok(!s.w.closed);
  assert.ok(r.setGoal(w.gate.x,0));
  assert.equal(r.toggleGate().ok,false);
  assert.ok(!s.w.closed);
  assert.ok(r.setGoal(89,0));
  s.p=atGround(w,w.gate.x-1,0);
  assert.equal(r.toggleGate().ok,false);
});

test("pedestrian and umbrella stay within the simulated envelope in a complete walk",()=>{
  for(const w of [district("han"),district("lanes")]){
    const p=w.movers.find(o=>o.kind==="pedestrian");
    const obj=walker(p);
    for(let i=0;i<=60;i++){
      const t=i/60*2*Math.PI/p.omega;
      obj.userData.animate(moving(w,p,t),t);
      obj.updateMatrixWorld(true);
      const b=new Box3(),matrix=new Matrix4(),v=new Vector3();
      obj.traverse(m=>{
        if(!m.isMesh)return;
        const attr=m.geometry.getAttribute("position");
        for(let k=0;k<(m.isInstancedMesh?m.count:1);k++){
          if(m.isInstancedMesh){m.getMatrixAt(k,matrix);matrix.premultiply(m.matrixWorld)}
          else matrix.copy(m.matrixWorld);
          for(let j=0;j<attr.count;j++)b.expandByPoint(v.fromBufferAttribute(attr,j).applyMatrix4(matrix));
        }
      });
      for(const axis of ["x","y","z"])assert.ok(Math.max(Math.abs(b.min[axis]),Math.abs(b.max[axis]))<=p["r"+axis],
        [axis,b.min[axis],b.max[axis]].join(" "));
    }
  }
});

test("the five presentation scenarios can be recomputed with and without a rendered history",()=>{
  for(const id of Object.keys(venues)){
    const a=district(id,33003),b=district(id,33003);
    const task=challenge(a,"special",8);
    const {result}=scoreDistrict(a,task,"guard",actor);
    const r=districtTrial(b,task,"guard",actor);
    while(r.s.status==="flying")r.tick();
    assert.equal(r.s.status,result.end);
    assert.equal(r.s.distance,result.path);
    assert.equal(r.s.ticks,result.decisions);
    assert.equal(r.s.interventions,result.interventions);
    assert.equal(r.s.minFree,result.minFree);
    assert.equal(r.logs.length,result.decisions);
    assert.equal(r.s.goalId-1,result.changed);
    assert.ok(distance(r.s.p,r.s.goal)===result.finalError);
    if(id==="tiandi")assert.equal(result.closed,1);
  }
});
