// Deliberately synthetic street blocks. The gaps, not a target track, define
// accessibility. Nothing in this generator can access the aircraft or goal.
import {random} from "../world.mjs";
import {atGround,box,tree,valid} from "./scene.mjs";
import {districtSession} from "./districts.mjs";
import {withAlleys,alleyRoute} from "./alleys.mjs";
import sample from "../../docs/city/lanes.json" with {type:"json"};

export const courtNames=["斜巷与庭树","长街与支路","高层与窄巷"];
export function courts(seed=80601){
  if(!Number.isSafeInteger(seed))throw Error("Invalid housing layout");
  const rng=random(Math.imul(0x7ed55d16+seed,0x9e3779b1)),variant=seed%3;
  const w={id:"lanes",profile:"courts",fine:true,siteId:"tower",name:"错落里弄",
    area:courtNames[variant],kind:"street",seed,level:3,phase:rng()*Math.PI*2,center:sample.center,
    angle:sample.yaw,trees:[],roads:[{x:0,z:0,rx:110,rz:1.52,walk:true}],cars:[],buildings:[],
    movers:[],solids:[],cells:new Map(),spatial:{stamp:0},scan:{},search:[],passages:[]};
  const n=variant===1?8:10;
  const corners=Array.from({length:n+1},(_,i)=>-85+i*170/n+(i&&i<n?(rng()-.5)*3.2:0));
  const gaps=corners.map((_,i)=>i===0||i===n?4:3.85+2.3*rng());
  function occupant(x,z,u,v,kind,speed){
    const person=kind==="pedestrian",d=Math.hypot(u-x,v-z);
    w.movers.push({kind,id:w.movers.length,a:[x,z],b:[u,v],type:"box",phase:rng()*Math.PI*2,
      omega:2*speed/d,lift:person?1.21:3.30,rx:person?.82:.79,rz:person?.82:.79,ry:person?1.235:.46});
  }
  function home(x0,x1,z0,z1,design,tall){
    const h=3.55*(2+Math.floor(rng()*(tall?7:3)))+.4;
    const b=box(w,"building",(x0+x1)/2,(z0+z1)/2,x1-x0,z1-z0,h+.5,-.5);
    Object.assign(b,{design,variant:rng(),rowHouse:true,flat:tall||rng()>.42});
    w.buildings.push(b);
  }
  const sign=rng()<.5?-1:1;
  for(let i=0;i<n;i++){
    const x0=corners[i]+gaps[i]/2,x1=corners[i+1]-gaps[i+1]/2;
    const x=(x0+x1)/2,span=x1-x0;
    const z=variant===0?sign*(i%4-1.5)*3.45+rng()*2:
      variant===1?Math.sin(i*1.36)*5.5:sign*(i%2?1:-1)*(3+3*rng());
    const half=1.85+rng()*(variant===1?2.1:1.13);
    const count=variant===1?5:4;
    for(const side of [-1,1]){
      const depth=(54-side*z-half)/count;
      const yard=1+Math.floor((count-1)*rng());
      const tall=(variant===2||i%3===2)&&rng()<.85;
      const design=Math.floor(rng()*4);
      for(let j=0;j<count;j++){
        const lane=2.9+rng()*1.74;
        const near=z+side*(half+depth*j),far=near+side*(depth-lane);
        const left=x0+rng()*.78,right=x1-rng()*.81;
        const a=Math.min(near,far),b=Math.max(near,far);
        if(j===yard&&(i+(side>0?1:0))%3!==0){
          tree(w,x-.08*span,(a+b)/2,6.1+rng()*2.85,Math.floor(rng()*1e7));
          box(w,"bench",x+.32*span,(a+b)/2,1.24,.86,1.08);
          box(w,"planter",left+.68,(a+b)/2,.92,Math.min(4,b-a),1.33);
          continue;
        }
        if(j===0&&side===1&&i%3===0){
          const poleX=left+.45,poleZ=b+.51;
          box(w,"lantern",poleX,poleZ,.25,.25,4.53);
          box(w,"fixture",poleX,poleZ,.58,.58,.67,4.23);
        }
        if(span>=15&&rng()<.49){
          const split=left+(right-left)*(.44+rng()*.12);
          home(left,split-.07,a,b,design,tall);
          home(split+.07,right,a+.38,b-.53,(design+1)%4,tall);
        }else home(left,right,a,b,rng()<.59?design:Math.floor(rng()*4),tall);
      }
    }
    if(i){
      const cx=corners[i];
      w.roads.push({x:cx,z:0,rx:gaps[i]*.4,rz:60,walk:true});
      const type=i%3===0?"drone":"pedestrian";
      occupant(cx,-49,cx,49,type,type==="drone"?4.8+rng()*1.8:1.3+rng()*.65);
    }
  }
  for(const x of [-93,93])for(const z of [-42,-23,21,43]){
    if(Math.abs(z)>32)tree(w,x,z,7.3,Math.floor(rng()*1e7));
    else w.cars.push(box(w,"car",x,z,4.65,2.08,1.94));
  }
  return w;
}

export function courtFlight(w,mode,actor,cap=11,continuous=false,seed=1024,record=true){
  const run=districtSession(w,mode,actor,cap,seed,continuous,record);
  run.randomGoal=()=>{
    for(let i=0;i<75;i++){
      const x=run.rng()*190-95,z=run.rng()*112-56;
      const p=atGround(w,x,z);
      if(!valid(w,p,run.s.time,1.03)||Math.hypot(x-run.s.p[0],z-run.s.p[2])<70)continue;
      if(Math.hypot(x-run.s.goal[0],z-run.s.goal[2])<14||!alleyRoute(w,run.s.p,p).length)continue;
      return run.setGoal(x,z,"random");
    }
    run.event("未找到可用新目标");
    return false;
  };
  return withAlleys(run);
}
