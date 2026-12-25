import {liveMission} from "./missions.mjs";
import {surveyTour} from "./survey-tour.mjs";
import {tours,tour} from "./tours.mjs";
import {homeTour} from "./home-tour.mjs";
import {drawMap} from "./drawmap.mjs";
import {liveView} from "./visual.mjs";
import {loadActor} from "./navigator.mjs";
import {specialist} from "./specialist.mjs";
import {ground} from "./scene.mjs";
import {norm,distance} from "../world.mjs";
import net from "selected:default";
import localNet from "selected:local";

const pad=n=>String(Math.floor(n)).padStart(2,"0");
const clock=t=>pad(t/60)+":"+pad(t%60);
const mint="#8fffe2",secondary="#e4ecef",gold="#ffcd79";
function instrument(ctx,flight,chart){
  const {run,frames}=flight,{s}=run;
  const w=s.w;
  const shadow=ctx.createLinearGradient(0,0,0,1080);
  shadow.addColorStop(0,"#051010d4");shadow.addColorStop(.19,"#05131900");
  shadow.addColorStop(.79,"#09131400");shadow.addColorStop(1,"#061215ec");
  ctx.fillStyle=shadow;ctx.fillRect(0,0,1920,1080);
  const label=(str,x,y,size=22,c="#ffffff",bold=500)=>{
    ctx.fillStyle=c;
    ctx.font=bold+" "+size+"px 'Microsoft YaHei UI',Arial,sans-serif";
    ctx.shadowColor="#0007";ctx.shadowBlur=3;ctx.shadowOffsetY=2;
    ctx.fillText(str,x,y);
    ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  };
  ctx.fillStyle=mint;ctx.fillRect(54,42,4,38);
  label(w.name+" · "+w.area,76,75,34,"#fff",650);
  label("三维导航仿真     /     第一视角     /     "+(localNet?"局部 PPO":"PPO")+" + 引导与过滤",76,118,21,secondary);
  if(w.closed)label("中街施工封闭",76,154,21,gold);
  ctx.textAlign="right";
  label(clock(s.time)+"    /    "+clock(frames/60),1864,75,30,"#fff",600);
  label(run.actor.version+"   ·   种子 "+run.actor.seed+"   ·   决策 "+s.ticks,1864,116,21,secondary);
  ctx.textAlign="left";
  const metric=(title,value,u,left,color="#fff")=>{
    label(title,left,927,20,secondary);
    label(value,left,983,40,color,600);
    label(u,left+ctx.measureText(value).width+10,983,20,secondary);
  };
  metric("航速",norm(s.v).toFixed(1),"m/s",55);
  metric("离地高度",(s.p[1]-ground(w,s.p[0],s.p[2])).toFixed(1),"m",245);
  metric("净空",s.free.toFixed(2),"m",430,s.free<1?gold:mint);
  metric("目标距离",distance(s.p,s.goal).toFixed(1),"m",612);
  label("到达 "+run.arrivals+"    改点 "+run.replaced+"    自动改写 "+s.interventions+"/"+s.ticks+"    碰撞 "+run.collisions,853,928,22);
  const state=s.status!=="flying"?({collision:"发生碰撞",timeout:"目标超时",unreachable:"无法规划",arrived:"已到达"})[s.status]:
    s.time-s.lastGoalChange<1&&s.goalId>1?"新目标 "+s.goalId:s.decision?.reason?"指令过滤":"PPO 控制";
  label(state+"    /    "+(s.distance/1000).toFixed(2)+" km",853,981,31,s.decision?.reason?gold:mint,600);
  ctx.fillStyle="#0a1316bd";ctx.fillRect(1490,748,375,249);
  ctx.drawImage(chart,1495,755,365,237);
  ctx.fillStyle="#ffffff59";ctx.fillRect(56,1018,1808,3);
  ctx.fillStyle=mint;ctx.fillRect(56,1018,1808*s.frame/frames,3);
  label(w.profile==="survey"?"轮廓 © OpenStreetMap 贡献者 · OpenFreeMap / OpenMapTiles     材质 Poly Haven · EZ Tree     立面及交通为模拟":
    "远景 © OpenStreetMap 贡献者 · OpenFreeMap / OpenMapTiles     材质 Poly Haven · EZ Tree     合成试验区",56,1052,16,secondary);
}

async function start(){
  const actor=localNet?specialist(localNet):loadActor(net);
  const screen=document.querySelector("canvas");
  const view=await liveView(screen);
  const layer=document.createElement("canvas");
  const chart=document.createElement("canvas");
  chart.style.cssText="position:fixed;left:-500px;top:0;width:365px;height:237px";
  document.body.appendChild(chart);
  window.capture=async ({job,seconds,bitrate,quality})=>{
    const fps=60;
    const flight=job==="survey"?surveyTour(actor,seconds):job==="homes"?homeTour(actor,seconds):Object.hasOwn(tours,job)?
      tour(job,actor,seconds):localNet?tour(job,actor,seconds):liveMission(job,actor,seconds);
    const {s}=flight.run;
    const map=drawMap(chart,()=>flight.run,()=>{});
    view.load(s.w,quality);
    view.draw(s);
    layer.width=1920;layer.height=1080;
    const ctx=layer.getContext("2d",{alpha:false});
    const config={codec:"avc1.64002a",width:layer.width,height:layer.height,avc:{format:"annexb"},framerate:fps,bitrate,
      hardwareAcceleration:"prefer-hardware",latencyMode:"realtime"};
    if(!(await VideoEncoder.isConfigSupported(config)).supported)config.hardwareAcceleration="no-preference";
    if(!(await VideoEncoder.isConfigSupported(config)).supported)throw Error("H.264 1080p60 encoder unavailable");
    let error=null,output=0;
    const buffers=[];
    const encoder=new VideoEncoder({
      error:e=>{error=e},
      output:chunk=>{
        const buf=new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);buffers.push(buf);output++;
      }
    });
    encoder.configure(config);
    const flush=async()=>{
      if(error)throw error;
      if(!buffers.length)return;
      const bytes=new Blob(buffers);
      buffers.length=0;
      const payload=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(",")[1]);
        reader.onerror=reject;
        reader.readAsDataURL(bytes);
      });
      await window.deliver(payload);
    };
    let i=0;
    while(flight.tick()){
      if(error)throw error;
      view.draw(s);
      if(view.renderer.getContext().isContextLost())throw Error("WebGL context lost");
      ctx.drawImage(screen,0,0,1920,1080);
      if(i%3===0||i+1===flight.frames)map.paint();
      instrument(ctx,flight,chart);
      const frame=new VideoFrame(layer,{timestamp:Math.round(i*1000000/fps)});
      encoder.encode(frame,{keyFrame:i%(fps*2)===0});
      frame.close();i++;
      if(encoder.encodeQueueSize>6)await new Promise(resolve=>encoder.addEventListener("dequeue",resolve,{once:true}));
      if(i%30===0)await flush();
      if(i%(fps*30)===0)console.log("Rendered "+i+"/"+flight.frames+" | reached "+flight.run.arrivals);
    }
    await encoder.flush();await flush();
    encoder.close();
    if(error)throw error;
    if(output!==i||s.frame!==i)throw new Error("Frame count mismatch: "+i+" "+output+" "+s.frame);
    const evidence=flight.summary();
    // Transfer observations in bounded chunks; do not serialize the full
    // 600 s trace via a single browser automation message.
    for(let first=0;first<evidence.logs.length;first+=200)
      await window.deliverTrace(JSON.stringify(evidence.logs.slice(first,first+200)));
    delete evidence.logs;
    return {config,evidence};
  };
  document.body.dataset.ready="true";
}
start().catch(e=>{document.body.dataset.failed=e.message;console.error(e)});
