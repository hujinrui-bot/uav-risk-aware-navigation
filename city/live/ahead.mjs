import {clamp,norm} from "../world.mjs";
import {margin,objectDistance,BODY} from "./scene.mjs";
import {OBS} from "./dynamics.mjs";
import {speedEnvelope} from "./navigator.mjs";
import cfg from "./ahead.json" with {type:"json"};

export const dimensions=OBS+cfg.extra;
// Eight probes encode *consequences*, not a choice or a desired action.
// The controller can request any velocity within the normal envelope.
const probes=[[1,0],[1,.12],[1,-.12],[1,.33],[1,-.33],[.55,0],[.55,.53],[.55,-.53]];
const fan=probes.map(([v,a])=>[v*Math.cos(a),v*Math.sin(a)]);

export function context(s){
  const speed=norm(s.v);
  const active=s.measured.some(o=>Math.hypot(o.x-s.p[0],o.z-s.p[2])<12);
  return {limit:speedEnvelope(s,s.activeGoal),steps:Math.ceil(clamp(.63+speed/s.maxAccel,active?1.35:.83,1.75)*10),
    safe:clamp(.32+speed*.064,active?.69:.4,.99)};
}

// Same coarse constant-request kinematics as the original safety check.
// Obstacles are extrapolated from noisy observations, never future truth.
// Results are signed clearances. No action or controller state is modified.
export function probe(s,cmd,steps,features=null,offset=0,safe=0){
  let [x,y,z]=s.p,[vx,vy,vz]=s.v,[ax,ay,az]=s.a;
  let clearance=3;
  for(let i=1;i<=steps;i++){
    const dx=(cmd[0]-vx)/s.tau,dz=(cmd[2]-vz)/s.tau;
    const k=Math.min(1,s.maxAccel/(Math.hypot(dx,dz)||1)),mix=i===1?.59:.92;
    ax+=(dx*k-ax)*mix;az+=(dz*k-az)*mix;ay+=(clamp((cmd[1]-vy)/.23,-6,6)-ay)*mix;
    x+=(vx+ax*.05)*.1;y+=(vy+ay*.05)*.1;z+=(vz+az*.05)*.1;
    vx+=ax*.1;vy+=ay*.1;vz+=az*.1;
    clearance=Math.min(clearance,margin(s.w,x,y,z,null,null,s.previewItems,3));
    for(const o of s.measured)clearance=Math.min(clearance,
      objectDistance(o,x-o.vx*i*.1,y,z-o.vz*i*.1)-BODY);
    if(features&&i===6)features[offset]=clamp((clearance-safe)*1.35,-1,1);
    if(clearance<.04){
      if(features&&i<6)features[offset]=clamp((clearance-safe)*1.35,-1,1);
      clearance+=i*.001;break;
    }
  }
  if(features)features[offset+1]=clamp((clearance-safe)*1.35,-1,1);
  return clearance;
}

export function lookahead(s,obs,mask=false){
  const out=s.probes??=new Float32Array(dimensions);
  out.set(obs,0);
  if(mask){out.fill(0,OBS);return out}
  const opt=context(s),{limit,steps,safe}=opt;
  const [c,b]=s.axes;
  // 18 m at nominal speed plus the scoring radius; local() includes all
  // static solids that can enter that range. Dynamic geometry comes from observe().
  s.previewItems=neighbours(s);
  s.previewOptions=opt;
  const up=clamp((s.activeGoal[1]-s.p[1])*1.6,-2,2);
  for(let i=0;i<fan.length;i++){
    const [forward,side]=fan[i];
    const cmd=[(c*forward-b*side)*limit,up,(b*forward+c*side)*limit];
    probe(s,cmd,steps,out,OBS+i*2,safe);
  }
  out[88]=s.turn??1;
  out[89]=limit/11;
  out[90]=safe;
  out[91]=steps/18;
  out[92]=(s.command[0]*c+s.command[2]*b)/11;
  out[93]=(s.command[2]*c-s.command[0]*b)/11;
  out[94]=(s.a[0]*c+s.a[2]*b)/10;
  out[95]=(s.a[2]*c-s.a[0]*b)/10;
  return out;
}
import {local} from "./scene.mjs";
function neighbours(s){return local(s.w,s.p[0],s.p[2],23,s.previewItems??[])}

export function aheadActor(net){
  const sizes=[dimensions,128,96,3];
  if(net?.version!=="fpv-4"||!cfg.seeds.includes(net.seed)||!Number.isInteger(net.steps)||
     net.steps<=0||net.noHistory!==false||net.layers?.length!==3)throw Error("先行预测模型不匹配");
  const layers=net.layers.map(({w,b},i)=>{
    if(w.length!==sizes[i+1]||b.length!==w.length||!b.every(Number.isFinite)||
      w.some(row=>row.length!==sizes[i]||!row.every(Number.isFinite)))throw Error("模型参数不完整");
    return {w:w.map(row=>Float32Array.from(row)),b:Float32Array.from(b),v:new Float32Array(w.length)};
  });
  function predict(obs){
    if(obs.length!==dimensions||!obs.every(Number.isFinite))throw Error("前瞻观测不完整");
    let v=obs;
    for(const [k,layer] of layers.entries()){
      for(let i=0;i<layer.w.length;i++){
        const w=layer.w[i];
        let a=layer.b[i];
        for(let j=0;j<w.length;j++)a+=w[j]*v[j];
        layer.v[i]=k===2?clamp(a,-1,1):Math.tanh(a);
      }
      v=layer.v;
    }
    return Array.from(v);
  }
  return {seed:net.seed,steps:net.steps,noHistory:false,version:cfg.version,predict};
}

// Keep state references per flight; the same weight object may be used for
// multiple simultaneous trials. Only extend the policy input, never its output.
export function bindAhead(run,actor,mask=false){
  if(actor?.version!==cfg.version||!actor.predict)throw Error("没有加载前瞻模型");
  const {s}=run;
  const bound={version:cfg.version+(mask?"-masked":""),seed:actor.seed,steps:actor.steps,noHistory:false,
    infer:obs=>actor.predict(lookahead(s,obs,mask))};
  run.actor=bound;
  if(!run.hasPreviewLogger){
    const tick=run.tick;
    run.tick=()=>{
      const n=run.logs.length;
      tick();
      if(run.logs.length>n&&run.actor?.version?.startsWith(cfg.version)){
        run.logs.at(-1).preview=Array.from(s.probes.subarray(OBS));
      }
    };
    run.hasPreviewLogger=true;
  }
  return bound;
}
