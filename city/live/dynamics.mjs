import {clamp,distance,norm,random,sub} from "../world.mjs";
import {ground,margin,valid,local,goalHeight,atGround,moving,extent} from "./scene.mjs";

export const HZ=60, STRIDE=6, DT=1/HZ, CONTROL=STRIDE*DT;
export const OBS=72, BEAMS=16, RANGE=18;
const tau=2*Math.PI;
export const length=(x,y,z)=>Math.sqrt(x*x+y*y+z*z);
export const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
export const rates=[5,8,11];

export function createState(w,start,goal,cap,seed,level=3) {
  const rng=random(seed),sigma=level/3;
  const free=margin(w,...start,0);
  return {w,p:start.slice(),v:[0,0,0],a:[0,0,0],command:[0,0,0],prior:[0,0,0],
    yaw:Math.atan2(goal[2]-start[2],goal[0]-start[0]),roll:0,pitch:0,rate:0,
    seed,rng,delay:Math.floor(rng()*(1+sigma*3)),maxAccel:9+(rng()-.5)*2*sigma,
    tau:.24+sigma*.09*rng(),drift:(rng()-.5)*sigma*.42,sigma,
    cap,goal:goal.slice(),time:0,frame:0,started:0,goalId:1,status:"flying",collision:null,
    distance:0,peak:0,minFree:free,free,
    ticks:0,interventions:0,idle:0,lastGoalChange:0,measured:[],history:new Map(),near:[],
    scans:new Float32Array(BEAMS*3),obs:new Float32Array(OBS),activeGoal:goal.slice(),lastAction:[0,0,0]};
}

// Update goal in place. Even a reversal cannot change the current momentum.
export function retarget(s,x,z) {
  if(!Number.isFinite(x)||!Number.isFinite(z))return false;
  const p=atGround(s.w,x,z);
  if(!valid(s.w,p,s.time)||s.status==="collision")return false;
  s.goal=p;s.goalId++;s.lastGoalChange=s.time;s.idle=0;
  s.status="flying";
  return true;
}

export function frameOf(s,goal) {
  const dx=goal[0]-s.p[0],dz=goal[2]-s.p[2],d=Math.sqrt(dx*dx+dz*dz);
  return d>.001?[dx/d,dz/d,d]:[Math.cos(s.yaw),Math.sin(s.yaw),d];
}

// Virtual segmented range scanner. Project conservative cross-sections onto
// azimuth sectors at three heights, including the seam at the back.
function sweep(out,index,dx,dz,r) {
  const d2=dx*dx+dz*dz;
  if(d2>(RANGE+r)**2)return;
  const d=Math.sqrt(d2);
  const angle=Math.atan2(dz,dx)*BEAMS/tau;
  const half=d<=r?BEAMS/2:Math.asin(r/d)*BEAMS/tau;
  const value=Math.max(0,Math.min(1,1-(d-r)/RANGE));
  for(let j=Math.ceil(angle-half-.5);j<=angle+half+.5;j++){
    const k=index*BEAMS+((j+BEAMS)&(BEAMS-1));
    if(value>out[k])out[k]=value;
  }
}
function scanObject(s,o,c,b) {
  const px=s.p[0],py=s.p[1],pz=s.p[2];
  const out=s.scans;
  for(let i=0;i<3;i++){
    const y=py+(i-1)*1.65;
    if(Math.abs(o.y-y)>o.ry+.38)continue;
    let x=o.x-px,z=o.z-pz,r;
    if(o.type==="box"){
      // A box is represented by its closest patch, corners and angular extent.
      const a=clamp(-x,-o.rx,o.rx),d=clamp(-z,-o.rz,o.rz);
      const u=x+a,v=z+d;
      const span=Math.sqrt(u*u+v*v);
      if(span>RANGE)continue;
      const wide=Math.min(4.2,Math.max(o.rx,o.rz));
      sweep(out,i,c*u+b*v,c*v-b*u,Math.min(.7,wide));
      for(const sign of [-1,1]) {
        const xx=o.rx>o.rz?x+clamp(a+sign*wide,-o.rx,o.rx):u;
        const zz=o.rx>o.rz?v:z+clamp(d+sign*wide,-o.rz,o.rz);
        sweep(out,i,c*xx+b*zz,c*zz-b*xx,wide*.34);
      }
      continue;
    }
    if(o.type==="limb"){
      const f=clamp((y-o.a[1])/(o.dy||.0001));
      x=o.a[0]+o.dx*f-px;z=o.a[2]+o.dz*f-pz;
      r=o.r+.24;
    }else r=Math.sqrt(Math.max(0,o.rx**2-((y-o.y)/1.18)**2))+.18;
    sweep(out,i,c*x+b*z,c*z-b*x,r);
  }
}

export function observe(s,subgoal=s.goal,noHistory=false) {
  const [fx,fz,d]=frameOf(s,subgoal),[x,y,z]=s.p,[vx,vy,vz]=s.v;
  const obs=s.obs;
  s.activeGoal=subgoal;
  s.axes=[fx,fz];
  const h=y-ground(s.w,x,z);
  const [gx,gz,gdist]=frameOf(s,s.goal);
  obs[0]=clamp(d/24);obs[1]=clamp((subgoal[1]-y)/4,-1,1);
  obs[2]=(fx*vx+fz*vz)/11;obs[3]=(fx*vz-fz*vx)/11;obs[4]=vy/4;
  obs[5]=s.roll;obs[6]=s.pitch;obs[7]=s.rate/3;
  obs[8]=Math.cos(s.yaw)*fx+Math.sin(s.yaw)*fz;
  obs[9]=Math.cos(s.yaw)*fz-Math.sin(s.yaw)*fx;
  obs[10]=(h-goalHeight)/4;obs[11]=s.cap/11;
  obs[12]=clamp(gdist/50);obs[13]=gx*fx+gz*fz;obs[14]=gz*fx-gx*fz;
  obs[15]=clamp(d/6);
  s.scans.fill(0);
  local(s.w,x,z,RANGE,s.near);
  for(let k=0;k<s.near.length;k++)scanObject(s,s.near[k],fx,fz);
  const hx=extent[0]-Math.abs(x),hz=extent[1]-Math.abs(z);
  for(let k=0;k<3;k++){
    if(hx<RANGE)sweep(s.scans,k,Math.sign(x)*fx*hx,-Math.sign(x)*fz*hx,1.2);
    if(hz<RANGE)sweep(s.scans,k,Math.sign(z)*fz*hz,Math.sign(z)*fx*hz,1.2);
  }
  let closest=RANGE;
  s.measured.length=0;obs.fill(0,64);
  for(const mover of s.w.movers){
    const o=moving(s.w,mover,s.time);
    const dx=o.x-x,dz=o.z-z;
    const dist=Math.sqrt(dx*dx+dz*dz);
    if(dist>RANGE+1){s.history.delete(o.id);continue}
    scanObject(s,o,fx,fz);
    const old=s.history.get(o.id);
    const mx=o.x+(s.rng()-.5)*.035*s.sigma,mz=o.z+(s.rng()-.5)*.035*s.sigma;
    const dt=s.time-(old?.t??0);
    const ux=old&&dt>.001?(mx-old.x)/dt:0,uz=old&&dt>.001?(mz-old.z)/dt:0;
    const record={x:mx,y:o.y,z:mz,t:s.time,vx:ux,vz:uz,rx:o.rx,ry:o.ry,rz:o.rz,kind:o.kind,type:"box"};
    s.history.set(o.id,record);s.measured.push(record);
    if(dist<closest){
      closest=dist;
      obs[64]=(dx*fx+dz*fz)/RANGE;obs[65]=(dz*fx-dx*fz)/RANGE;
      obs[66]=(o.y-y)/5;obs[67]=o.rx/3;obs[68]=o.rz/3;
      obs[69]=noHistory?0:(ux*fx+uz*fz)/10;obs[70]=noHistory?0:(uz*fx-ux*fz)/10;
      obs[71]=!noHistory&&old?1:0;
    }
  }
  for(let i=0;i<s.scans.length;i++){
    const v=s.scans[i];
    obs[i+16]=v?clamp(v+(s.rng()-.5)*.009*s.sigma):0;
  }
  return obs;
}

export function desired(s,action){
  const [c,b]=s.axes;
  const x=clamp(action[0],-1,1),z=clamp(action[1],-1,1);
  const scale=s.cap/Math.max(1,Math.sqrt(x*x+z*z));
  return [(x*c-z*b)*scale,clamp(action[2],-1,1)*3.7,(x*b+z*c)*scale];
}

export function issue(s,v){
  if(!v.every(Number.isFinite))throw Error("Non-finite velocity command");
  s.prior=s.command;s.command=v;s.ticks++;
}

export function integrate(s){
  const target=s.frame%STRIDE<s.delay?s.prior:s.command;
  const {v,a,p}=s;
  const dt=DT;
  // Bounded acceleration, thrust response and motor lag, not a kinematic teleport.
  const ax=(target[0]-v[0])/s.tau,az=(target[2]-v[2])/s.tau;
  const factor=Math.min(1,s.maxAccel/(Math.sqrt(ax*ax+az*az)||1));
  const mix=.26;
  a[0]+=(ax*factor-a[0])*mix;
  a[2]+=(az*factor-a[2])*mix;
  a[1]+=(clamp((target[1]-v[1])/.23,-6,6)-a[1])*mix;
  v[0]+=(a[0]+s.drift*Math.sin(s.time*.87))*dt;
  v[1]+=a[1]*dt;
  v[2]+=(a[2]+s.drift*Math.cos(s.time*1.23))*dt;
  for(let j=0;j<3;j++)p[j]+=v[j]*dt;
  const speed=norm(v);
  s.peak=Math.max(speed,s.peak);s.distance+=speed*dt;
  const c=Math.cos(s.yaw),b=Math.sin(s.yaw);
  const heading=speed>.7?Math.atan2(v[2],v[0]):Math.atan2(s.goal[2]-p[2],s.goal[0]-p[0]);
  const rate=clamp(wrap(heading-s.yaw)*4.6,-2.6,2.6);
  s.rate+=clamp(rate-s.rate,-8*dt,8*dt);s.yaw=wrap(s.yaw+dt*s.rate);
  s.roll+=.14*(Math.atan2(a[2]*c-a[0]*b,9.81+a[1]*.35)-s.roll);
  s.pitch+=.14*(Math.atan2(a[0]*c+a[2]*b,9.81+a[1]*.35)-s.pitch);
  s.frame++;s.time=s.frame*dt;
  const hit=s.hitInfo??={};
  s.free=margin(s.w,...p,s.time,hit,null,3.8);
  s.minFree=Math.min(s.minFree,s.free);
  if(s.free<=0){s.status="collision";s.collision={...hit,pos:p.slice(),time:s.time}}
  else if(distance(p,s.goal)<=1.6&&speed<=2.5)s.status="arrived";
  s.idle=speed<.5?s.idle+dt:0;
  return s.status;
}

export function step(s,command){
  issue(s,command);
  for(let j=0;j<STRIDE&&s.status==="flying";j++)integrate(s);
  return s.status;
}
