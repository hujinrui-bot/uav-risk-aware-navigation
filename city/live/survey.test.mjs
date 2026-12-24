import test from "node:test";
import assert from "node:assert/strict";
import {contains,random} from "../world.mjs";
import {margin,objectDistance,atGround,valid,moving,BODY} from "./scene.mjs";
import {survey,streetFlight,starts,cellSize} from "./survey.mjs";
import {localPolicy} from "./local-model.mjs";
import {alleyRoute} from "./alleys.mjs";
import {projection} from "./projection.mjs";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {gunzipSync} from "node:zlib";
import {report,root,dir,checksum} from "./models.mjs";
import {surveyTour} from "./survey-tour.mjs";

const read=path=>JSON.parse(readFileSync(path));
const unpack=path=>JSON.parse(gunzipSync(readFileSync(path)));

test("survey map maintains footprint registration, including rotated walls and corners",()=>{
  const w=survey();
  assert.equal(w.profile,"survey");
  assert.ok(w.buildings.length>=90&&w.lines.length>=4);
  const rng=random(131);
  const projected=projection(421,243,2.76,-13,14);
  const d=Math.cos(w.angle),b=Math.sin(w.angle);
  let n=0;
  for(const o of w.buildings){
    const parts=o.boxes;
    assert.ok(parts.length);
    const hit=(x,z)=>parts.some(a=>objectDistance(a,x,3,z)<=1e-8);
    for(const ring of o.rings)for(let j=0;j<ring.length;j++){
      const [x,z]=ring[j],next=ring[(j+1)%ring.length];
      const [u,v]=projected.toWorld(...projected.toMap(x,z));
      const [east,south]=o.source[o.rings.indexOf(ring)][j];
      assert.ok(Math.hypot(w.center[0]+u*d-v*b-east,w.center[1]+u*b+v*d-south)<1e-6);
      for(let i=0;i<=10;i++)assert.ok(hit(x+(next[0]-x)*i/10,z+(next[1]-z)*i/10));
    }
    for(let j=0;j<180;j++){
      const x=o.x+(rng()-.5)*2*o.rx,z=o.z+(rng()-.5)*2*o.rz;
      if(!contains(o.rings,x,z))continue;
      n++;
      assert.ok(hit(x,z));
      assert.ok(!valid(w,atGround(w,x,z)));
    }
  }
  assert.ok(n>8000);
  assert.ok(Math.SQRT2*cellSize<=.55);
  assert.ok(w.solids.filter(o=>o.kind==="building").length<3700);
});

test("the surveyed course permits independent destinations and contains no traffic crossing a wall",()=>{
  const w=survey();
  assert.ok(w.movers.length>=2);
  for(const a of w.movers)for(let j=0;j<=140;j++){
    const p=moving(w,a,j*Math.PI*2/(a.omega*140));
    const rad=Math.hypot(p.rx,p.rz);
    for(let y=p.y-p.ry;y<=p.y+p.ry;y+=.5){
      for(const o of w.solids){
        if(Math.abs(o.x-p.x)>o.rx+rad||Math.abs(o.z-p.z)>o.rz+rad)continue;
        assert.ok(objectDistance(o,p.x,y,p.z)>rad,JSON.stringify([a.id,j,o.id]));
      }
    }
  }
  for(const [i,pair] of starts.entries()){
    const run=streetFlight(w,i,"guard",localPolicy(),8,false);
    const {s}=run;
    assert.ok(valid(w,s.p,0)&&valid(w,s.goal,0),pair.name);
    const route=alleyRoute(w,s.p,s.goal);
    assert.ok(route.length>1,pair.name);
    for(let i=1;i<route.length;i++)for(let t=0;t<=1;t+=.05){
      const p=route[i].map((v,j)=>v*t+route[i-1][j]*(1-t));
      assert.ok(margin(w,...p,null)>.2);
    }
    assert.ok(margin(w,...s.p,0)>BODY);
    assert.deepEqual(run.targets[0].p,s.goal);
    assert.equal(s.frame,0);
    for(let j=0;j<45;j++)run.tick();
    const state=[...s.p,...s.v,s.frame,s.time];
    if(i===0){
      assert.ok(valid(w,atGround(w,-86,27),0));
      assert.equal(run.setGoal(-86,27),false);
      assert.equal(s.goalId,1);
    }
    const to=starts[(i+1)%starts.length].to;
    assert.ok(run.setGoal(...to));
    assert.deepEqual([...s.p,...s.v,s.frame,s.time],state);
    const blocked=w.buildings[5].boxes[0];
    assert.ok(!run.setGoal(blocked.x,blocked.z));
    for(let j=0;j<6;j++)run.tick();
    assert.equal(s.decision.goal,s.goalId);
    assert.equal(run.logs.at(-1).model.version,"fpv-4-local");
  }
});

test("both alley protocols retain all tasks, failures, seeds and input digests",()=>{
  for(const variant of [".","rapid"]){
    const out=resolve(report,"survey",variant);
    const plan=read(resolve(out,"protocol.json")),data=read(resolve(out,"results.json"));
    assert.equal(data.protocol,checksum(resolve(out,"protocol.json")));
    assert.equal(plan.shapes,checksum(resolve(root,"docs/city/wuhan.json")));
    for(const [file,sum] of Object.entries(plan.source))assert.equal(checksum(resolve(dir,file)),sum,file);
    assert.deepEqual(plan.changes,[309,variant==="rapid"?403:653]);
    const logs=resolve(out,"episodes.json.gz");
    assert.equal(data.episodes,checksum(logs));
    const rows=unpack(logs);
    assert.equal(new Set(rows.map(r=>r.key)).size,960);
    for(const [mode,stats] of Object.entries(data.groups)){
      const part=rows.filter(r=>r.mode===mode);
      assert.equal(part.length,stats.n);
      for(const status of ["arrived","collision","timeout","incomplete","unreachable"]){
        assert.equal(part.filter(r=>r.status===status).length,stats[status]);
      }
      assert.equal(part.reduce((sum,r)=>sum+r.edits,0),stats.interventions);
      assert.equal(part.reduce((sum,r)=>sum+r.decisions,0),stats.decisions);
      assert.ok(part.every(r=>r.maxWait<6&&r.invalid===1));
      assert.ok(part.every(r=>r.status!=="arrived"||(r.remaining<=1.6&&r.changed===(r.reverse?2:0))));
    }
    for(const {key,sha256} of Object.values(data.examples)){
      const file=resolve(out,key+".json.gz");
      assert.equal(checksum(file),sha256);
      const item=unpack(file);
      assert.deepEqual(item.case,rows.find(r=>r.key===key));
      assert.equal(item.logs.length,item.decisions);
    }
  }
});
test("continuous alley flight can be recomputed from requests without a trajectory",()=>{
  const {defaultSeed,results}=read(resolve(report,"survey","tours.json"));
  for(const row of results){
    const path=resolve(report,"tours",row.archive);
    assert.equal(checksum(path),row.sha256);
    if(row.model.seed!==defaultSeed)continue;
    const reference=unpack(path);
    const sim=surveyTour(localPolicy(defaultSeed));
    while(sim.tick()){}
    const actual=sim.summary();
    assert.equal(actual.frames,6000);
    assert.equal(actual.logs.length,1000);
    assert.equal(actual.changed,3);
    assert.equal(actual.arrivals,reference.arrivals);
    assert.equal(actual.events.filter(e=>e.label==="任务开始").length,1);
    for(const [i,d] of actual.logs.entries()){
      const r=reference.logs[i];
      assert.equal(d.goal,r.goal);
      assert.equal(d.reason,r.reason);
      for(const key of ["x","v","cmd","action","obs"])
        assert.ok(d[key].every((v,j)=>Math.abs(v-r[key][j])<1e-5));
    }
  }
});
