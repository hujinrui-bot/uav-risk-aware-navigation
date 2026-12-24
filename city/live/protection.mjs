// Post-study, not part of the frozen fpv-4 measurements. Called after decide()
// has recorded the previous command in s.prior and BEFORE integrating motion.
import {BODY,margin,objectDistance} from "./scene.mjs";
import {clamp,distance,norm} from "../world.mjs";
import {DT,frameOf,HZ} from "./dynamics.mjs";
import {speedEnvelope} from "./navigator.mjs";

export const variants=["original","response","reserve"];

// Propagate zero-order-held velocity requests. Match the actuator time
// constants, the remaining transport delay and acceleration saturation.
// Do not consult moving(w, object, futureTime), true wind or future sensors.
export function forecast(s,cmd,n,items,onStep) {
  let [x,y,z]=s.p,[vx,vy,vz]=s.v,[ax,ay,az]=s.a;
  let fixed=4,moving=4;
  for(let j=1;j<=n;j++){
    const target=j<=s.delay?s.prior:cmd;
    const rx=(target[0]-vx)/s.tau,rz=(target[2]-vz)/s.tau;
    const k=Math.min(1,s.maxAccel/(Math.sqrt(rx*rx+rz*rz)||1));
    ax+=(rx*k-ax)*.26;az+=(rz*k-az)*.26;
    ay+=(clamp((target[1]-vy)/.23,-6,6)-ay)*.26;
    vx+=ax*DT;vy+=ay*DT;vz+=az*DT;
    x+=vx*DT;y+=vy*DT;z+=vz*DT;
    if(onStep)onStep([x,y,z]);
    if(j%3===0||j===n)fixed=Math.min(fixed,margin(s.w,x,y,z,null,null,items,3));
    for(const o of s.measured){
      const t=j*DT;
      moving=Math.min(moving,objectDistance(o,x-o.vx*t,y,z-o.vz*t)-BODY);
    }
  }
  return {fixed,moving,free:Math.min(fixed,moving)};
}

export function amend(s,d,variant) {
  if(!variants.includes(variant))throw Error("Unknown filter variant "+variant);
  if(variant==="original")return d;
  const active=s.measured.length>0,relaxed=variant==="reserve";
  if(!active&&(!relaxed||!d.reason))return d;
  const speed=norm(s.v),max=speedEnvelope(s,d.waypoint);
  const n=Math.ceil(HZ*clamp(.67+speed/s.maxAccel,active?1.45:.88,1.8));
  const evalCmd=cmd=>forecast(s,cmd,n,s.shieldItems);
  const [cx,cz]=frameOf(s,d.waypoint);
  const forward=cmd=>cmd[0]*cx+cmd[2]*cz;
  const initial=evalCmd(d.raw);
  const accepted=d.reason?evalCmd(d.cmd):initial;
  const safe=relaxed?clamp(.26+.033*speed,.38,.66):d.safe;
  const dynamic=Math.max(.78,d.safe);
  const slack=g=>Math.min(g.fixed-safe,g.moving-dynamic);
  const closing=active&&Math.min(initial.moving,accepted.moving)<dynamic+.36;
  let best=d.cmd,gap=accepted;
  if(relaxed&&slack(initial)>=0&&forward(d.raw)>max*.23&&Math.abs(d.raw[1])<2.6) {
    best=d.raw;gap=initial;
  }else if(closing&&(slack(accepted)<0||d.reason)){
    // Include both the neural request and the previously flown velocity.
    // Score proximity to the issued command to discourage left/right flips.
    let score=-Infinity;
    const consider=(cmd,g=evalCmd(cmd))=>{
      const scoreNow=30*Math.min(0,slack(g))+1.25*Math.min(1.45,g.free)
        +.21*forward(cmd)-.098*distance(cmd,s.prior)-.039*distance(cmd,d.raw);
      if(scoreNow>score){score=scoreNow;best=cmd;gap=g}
    };
    consider(d.raw,initial);consider(d.cmd,accepted);
    if(Math.hypot(s.prior[0],s.prior[2])<=s.cap+1e-9)consider(s.prior);
    const v=Math.min(s.cap,Math.max(4,max));
    for(const a of [0,.39,-.39,.83,-.83,1.57,-1.57,2.36,-2.36,Math.PI]){
      const c=Math.cos(a),b=Math.sin(a);
      for(const y of [0,3.5,-3.5])consider([(cx*c-cz*b)*v,y,(cz*c+cx*b)*v]);
    }
    consider([0,0,0]);
    // Never swap the raw command for a worse predicted reserve when even
    // that request falls short, irrespective of the progress term.
    if(slack(gap)<0&&slack(gap)<slack(initial)){best=d.raw;gap=initial}
  }
  if(distance(best,d.cmd)<1e-6)return d;
  const changed=distance(best,d.raw)>=1e-6;
  const log={...d,previousPick:d.cmd,priorReason:d.reason,priorFree:d.free,cmd:best,
    reason:changed?"response":"",rawFree:initial.free,free:gap.free,safe,fine:{initial,gap,dynamic}};
  s.command=best;s.decision=log;
  s.interventions+=Number(changed)-Number(!!d.reason);
  return log;
}
