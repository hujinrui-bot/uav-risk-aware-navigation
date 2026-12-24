// Optional post-study PPO curriculum. A map-informed advisor is used to
// shape the reward only. No velocity from its control branch reaches step().
import {clamp,norm,distance} from "../world.mjs";
import {observe,HZ} from "./dynamics.mjs";
import {decide} from "./navigator.mjs";
import {forecast} from "./protection.mjs";

export function inputs(s,blind) {
  if(!s.guidance)return observe(s,s.goal,blind);
  // Share the current sensor buffers, noise stream and history; the decision
  // counter, actuator state and movement remain private to the PPO simulation.
  const advice={...s};
  const d=decide(advice,"geo",null);
  if(!d){
    s.guidance=false;
    s.turn=1;
    return observe(s,s.goal,blind);
  }
  for(const key of ["axes","path","pathId","plannedAt","pointer","activeGoal","turn","shieldItems"])s[key]=advice[key];
  s.advice=d;
  return s.obs;
}

export function evaluateRequest(s,cmd,local=false) {
  if(!s.guidance)return 0;
  const speed=norm(s.v);
  const steps=Math.ceil(HZ*clamp(.62+speed/s.maxAccel,.86,1.58));
  const g=forecast({...s,prior:s.command},cmd,steps,s.shieldItems);
  const worst=clamp(s.advice.safe+.12-g.free,0,1.45);
  const error=distance(cmd,s.advice.cmd)/s.cap;
  if(local){
    const shortfall=Math.max(0,s.advice.safe-g.free);
    const heading=cmd[0]*s.axes[0]+cmd[2]*s.axes[1];
    const tooSlow=heading<.25*Math.hypot(s.advice.raw[0],s.advice.raw[2]);
    const penalty=Math.min(2.65,error*error*1.94+error*.39);
    return penalty+1.23*worst+.85*worst*worst+.46*Number(shortfall>.01||tooSlow||Math.abs(cmd[1])>2.55);
  }
  return .36*worst+.35*worst*worst+.23*error*error;
}
