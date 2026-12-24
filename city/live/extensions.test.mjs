import test from "node:test";
import assert from "node:assert/strict";
import {scene,atGround} from "./scene.mjs";
import {createState,issue,integrate,step,retarget,STRIDE} from "./dynamics.mjs";
import {decide,policyVelocity} from "./navigator.mjs";
import {chosen,readSelection} from "./models.mjs";
import {makeTask} from "./tasks.mjs";
import {forecast,amend} from "./protection.mjs";
import {inputs,evaluateRequest} from "./subgoal.mjs";
import {interventions} from "./interventions.mjs";

const actor=chosen(readSelection(),"ppo",117);
test("intervention segments merge adjacent changes but do not infer avoided crashes",()=>{
  const rows=[{}, {reason:"progress",rawFree:.3},{reason:"clearance",rawFree:-.01},
    {reason:"clearance",rawFree:0},{reason:"",rawFree:2.4},{reason:"progress",rawFree:1.1}];
  assert.deepEqual(interventions(rows),{decisions:6,edits:4,retained:2,
    segments:[{start:1,end:3},{start:5,end:5}],clearance:2,progress:2,contactForecast:2,filtered:5,longest:3});
  assert.equal(interventions([]).longest,0);
});

test("short-horizon propagation respects all actuator delays without querying the future",()=>{
  const w=scene("han");
  for(let delay=0;delay<=3;delay++){
    const s=createState(w,atGround(w,65,0),atGround(w,-90,0),11,17);
    s.delay=delay;s.drift=0;
    s.v=[-.5,.1,1];s.a=[-2,-.3,1];
    s.command=[1,0,3.2];
    const cmd=[-8,1.5,.1];
    issue(s,cmd);
    const path=[];
    const blind={...s,w:{...w,get movers(){throw Error("Future actor access")}}};
    forecast(blind,cmd,60,null,p=>path.push(p));
    for(const expected of path){
      if(s.frame&&s.frame%STRIDE===0)issue(s,cmd);
      integrate(s);
      assert.deepEqual(s.p,expected);
    }
  }
});

test("teacher reward leaves every PPO command, state and 72-channel observation unchanged",()=>{
  let unlike=0,hints=0;
  for(const id of ["tower","plaza","han","tiandi"]){
    const w=scene(id,32002,3,"field"),task=makeTask(w,"cross",8);
    const init=()=>createState(w,task.start,task.points[0].p,task.cap,task.seed);
    const a=init(),b=init();a.guidance=true;
    for(let k=0;k<100&&a.status==="flying";k++){
      if(k===17||k===58)for(const s of [a,b]){
        const p=task.points[k===17?1:2].p;
        assert.ok(retarget(s,p[0],p[2]));
      }
      const obs=inputs(a,false);
      const d=decide(b,"guided",actor);
      assert.ok(d&&a.guidance);
      assert.deepEqual(obs,b.obs);
      assert.equal(a.ticks,k);
      assert.deepEqual(a.activeGoal,d.waypoint);
      if(a.activeGoal!==a.goal&&a.activeGoal[0]!==a.goal[0])hints++;
      const command=policyVelocity(a,a.activeGoal,actor.infer(obs));
      assert.deepEqual(command,d.cmd);
      assert.ok(Number.isFinite(evaluateRequest(a,command)));
      if(command.some((v,j)=>v!==a.advice.cmd[j]))unlike++;
      step(a,command);
      for(let n=0;n<6&&b.status==="flying";n++)integrate(b);
      for(const key of ["p","v","time","command","status","ticks","free","interventions"])assert.deepEqual(a[key],b[key]);
    }
  }
  assert.ok(unlike>100&&hints>100);
});

test("a stale or unknown filter is rejected",()=>{
  assert.throws(()=>amend({},{},"unknown"));
});
