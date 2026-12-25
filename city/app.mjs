import {icons} from "./icons.mjs";
import {english,local,translate,targetHint} from "./flight-copy.mjs";
import {rotorSound} from "./rotors.mjs";
import {scene,ground} from "./live/scene.mjs";
import {DT} from "./live/dynamics.mjs";
import {session,snapshot} from "./live/session.mjs";
import {loadActor} from "./live/navigator.mjs";
import {specialist} from "./live/specialist.mjs";
import models from "selected:all";
import {trial} from "./live/trial.mjs";
import {inspector} from "./live/inspector.mjs";
import {trace} from "./live/trace.mjs";
import {interventions} from "./live/interventions.mjs";
import {venues,district,districtSession,initialSeed} from "./live/districts.mjs";
import {survey,streetFlight,starts} from "./live/survey.mjs";
import {courts,courtFlight,courtNames} from "./live/courts.mjs";
import {denseCourts,denseFlight,denseNames} from "./live/courts-plus.mjs";
import {homeCourts,homeFlight,homeNames} from "./live/courts-homes.mjs";
import {drawMap} from "./live/drawmap.mjs";
import {liveView} from "./live/visual.mjs";
import {refineTextures} from "./surfaces.mjs";
import {distance,norm,clamp} from "./world.mjs";

const $=id=>document.getElementById(id);
const say=(id,v)=>{if($(id).textContent!==String(v))$(id).textContent=v};
const clock=t=>String(Math.floor(t/60)).padStart(2,"0")+":"+String(Math.floor(t%60)).padStart(2,"0");
for(const el of document.querySelectorAll("[data-ic]"))el.innerHTML=icons[el.dataset.ic];
const stateNames={flying:"导航中",arrived:"已到达",collision:"发生碰撞",unreachable:"无法规划",timeout:"任务超时"};
const collisionNames={building:"建筑",tree:"树木",lamp:"路灯",traffic:"动态车辆",car:"停放车辆",drone:"动态无人机",ground:"地面",boundary:"试验边界"};
Object.assign(collisionNames,{pedestrian:"行人",boulder:"岩石",stump:"树桩",log:"倒木",gate:"门架",
  fixture:"灯具",column:"支柱",lantern:"街灯",closure:"施工围挡",kiosk:"摊亭",awning:"雨棚",
  arch:"门楣",bridge:"连桥",portal:"架空层",directory:"路牌",shelter:"公交站",planter:"花池",bench:"长椅",
  rail:"护栏",pier:"码头",bollard:"系缆柱",atrium:"环岛展厅",divider:"隔离墩"});
const metres=x=>x.toFixed(Math.abs(x)<.05?3:2);
let run,view,ready=false,paused=true,cap=11,dirty=true,drag=null;
let timer,epoch=0,frames=0,fps=0,lastPaint=0,prior=0,acc=0,wasFlying=false;
let actors,chosenTrial=null,loadID=0;
const params=new URLSearchParams(location.search);
const audio=rotorSound($("sound"),icons,()=>notice(local("声音不可用，飞行不受影响","Sound unavailable. Flight can continue."),true));
const unlockAudio=()=>audio.unlock();
$("map").addEventListener("pointerup",unlockAudio);
$("map").addEventListener("keydown",e=>{if(e.key==="Enter")unlockAudio()});
for(const key of ["play","launchTest","random"])$(key).addEventListener("click",unlockAudio);
if(Object.hasOwn(venues,params.get("scene"))||["courts","dense","homes","survey"].includes(params.get("scene")))$("scene").value=params.get("scene");
let layout=/^(?:[0-9]|1[01])$/.test(params.get("layout"))?Number(params.get("layout")):0;
const layoutsCount=()=>$("scene").value==="survey"?starts.length:12;
if(layout>=layoutsCount())layout=0;
function layouts(freeMap=false){
  const id=$("scene").value,el=$("layout");
  el.replaceChildren();
  if(chosenTrial||freeMap){
    const name=chosenTrial?local("测试地图 · ","Trial map · ")+chosenTrial.map:local("自由任务 · ","Free flight · ")+run.s.w.seed;
    const item=new Option(name,"test");
    item.disabled=true;el.add(item);
  }
  const shuffleLabel=id==="survey"?local("同一地图更换起终点","Change start and target"):local("换一组障碍并重新开始","Shuffle layout and restart");
  $("shuffle").title=shuffleLabel;$("shuffle").setAttribute("aria-label",shuffleLabel);
  for(let j=0;j<layoutsCount();j++){
    const label=id==="survey"?starts[j].name:id==="courts"?courtNames[(80601+j)%3]:
      id==="dense"?denseNames[(80621+j-80601+3)%3]:id==="homes"?homeNames[(81401+j)%3]:
        venues[id][1+(initialSeed(id)+j)%3];
    el.add(new Option(translate(label)+" · "+String(j+1).padStart(2,"0"),String(j)));
  }
  if(!["lanes","survey","courts","dense","homes"].includes(id))el.add(new Option(local("原始长测场景","Endurance layout"),"-1"));
  el.value=chosenTrial||freeMap?"test":String(layout);
}
function controller(){
  const key=$("mode").value,local=key.startsWith("local-");
  const mode=key.replace(/^local-/,"");
  if(mode==="geo")return [mode,null];
  const seed=chosenTrial?.seed||(local?models.localSeed:models.defaultSeed);
  const group=local?actors.local:actors.base;
  const actor=group.find(a=>a.seed===seed&&a.noHistory===(mode==="blind"));
  if(!actor)throw Error(local("找不到所选模型","Selected model not found"));
  return [mode,actor];
}
function release(){
  if(!run.trial)return;
  run.release();
  run.verdict="";
  chosenTrial=null;
  layouts(true);
}
let experiments;
function launch(config){
  wasFlying=false;
  $("panel").close();
  chosenTrial=config;
  $("mode").value=config.control;
  layout=0;
  $("scene").value=config.id;
  $("auto").checked=false;
  setCap(config.cap);
  boot(true);
}
function notice(text,bad=false) {
  clearTimeout(timer);$("notice").hidden=false;
  say("notice",translate(text));$("notice").classList.toggle("bad",bad);
  timer=setTimeout(()=>{$("notice").hidden=true},3150);
}
function error(e) {
  console.error(e);paused=true;ready=false;
  audio.update(null,false);
  hint("invalid",local("请重新加载","Reload to retry."));
  $("loading").hidden=false;$("retry").hidden=false;$("progress").hidden=true;
  say("phase",local("运行异常 · ","Simulation error · ")+String(e.message||e).slice(0,165));$("play").disabled=true;
}
const statesEN={flying:"In flight",arrived:"Arrived",collision:"Collision",unreachable:"No route",timeout:"Timed out"};
const stateName=s=>(english()?statesEN:stateNames)[s.status];
let hintTimer;
function hint(tone,message){
  clearTimeout(hintTimer);
  $("mapGuide").dataset.tone=tone;
  say("guideText",message);
}
function guide(){
  hint(...targetHint(ready?run?.s:null,paused,run?.trial));
}
function sync(){
  if(!run)return;
  const s=run.s;
  const active=s.status==="flying",wait=paused&&active;
  guide();
  const label=wait?(s.time?local("已暂停","Paused"):local("待起飞","Ready")):stateName(s);
  const title=!active?label:paused?(s.time?local("继续","Resume"):local("开始飞行","Start flight")):local("暂停","Pause");
  document.body.dataset.state=wait?"paused":active||s.status==="arrived"?"active":"error";
  say("state",label);say("task",label+" · "+s.goalId);
  const btn=$("play");
  btn.querySelector("i").innerHTML=paused?icons.play:icons.pause;
  btn.querySelector("span").textContent=title;
  btn.title=title;btn.setAttribute("aria-label",title);
  btn.disabled=!active||!ready;
  $("random").disabled=s.status==="collision";
  say("goal","X "+s.goal[0].toFixed(1)+" m    Z "+s.goal[2].toFixed(1)+" m");
  const family=run.actor?.version==="fpv-4-local"?"4L":"4";
  say("model",run.mode==="geo"?local("几何基线","Geometric"):"PPO "+family+" · "+run.actor.seed+(run.actor.noHistory?" B":""));
  $("model").title=run.model()?[run.actor.version,run.actor.seed,run.actor.steps+local(" 步"," steps")].join(" / "):local("无神经网络","No neural network");
  $("trialState").hidden=!run.trial;
  $("gate").hidden=!s.w.gate;
  $("gate").disabled=s.status==="collision";
  $("gate").setAttribute("aria-pressed",String(!!s.w.closed));
  $("gate").querySelector("span").textContent=s.w.closed?local("解除封路","Open road"):local("封闭中街","Close road");
  if(run.trial)say("trialState",local("独立测试 · ","Trial · ")+run.trial.map+" · "+run.trial.cap+" m/s"+(run.verdict||""));
}
function choose(x,z){
  if(!ready)return;
  if(run.s.status==="collision"){notice(local("发生碰撞，请重置任务","Collision. Reset the flight first."),true);return}
  const before=run.s.goalId,initial=run.s.time===0;
  const ok=x===undefined?run.randomGoal():run.setGoal(x,z);
  if(!ok){
    hint("invalid",local("此处不可选，请点选空地","Blocked. Pick a clear spot."));
    hintTimer=setTimeout(guide,3500);
    notice(local("目标位于障碍物内或安全范围外，原目标保留","Not enough clearance. Target unchanged."),true);
    return;
  }
  release();
  run.s.pathId=null;
  if(initial||$("play").disabled){paused=false;prior=epoch=performance.now();frames=0}
  notice(local("目标已更新 · ","Target updated · ")+(before+1)+(paused?local("  已暂停"," · Paused"):""));
  dirty=true;sync();refresh();
}
const mini=drawMap($("map"),()=>run||{},choose);
$("language").disabled=false;
$("language").onclick=()=>{
  audio.label();
  $("notice").hidden=true;
  if(ready){
    layouts($("layout").value==="test"&&!chosenTrial);
    if(experiments)experiments.translate();
    if(run.verdict)run.verdict=experiments.verdict(run);
    sync();refresh();
  }else guide();
};

function fresh(autoplay){
  const [mode,actor]=controller();
  const id=$("scene").value;
  if(chosenTrial)run=trial(chosenTrial,actor);
  else if(id==="survey")run=streetFlight(survey(),layout,mode,actor,cap,$("auto").checked);
  else if(id==="courts")run=courtFlight(courts(80601+layout),mode,actor,cap,$("auto").checked);
  else if(id==="dense")run=denseFlight(denseCourts(80621+layout),mode,actor,cap,$("auto").checked);
  else if(id==="homes")run=homeFlight(homeCourts(81401+layout),mode,actor,cap,$("auto").checked);
  else if(layout===-1)run=session(scene(id),mode,actor,cap,1024,$("auto").checked);
  else run=districtSession(district(id,initialSeed(id)+layout),mode,actor,cap,1024,$("auto").checked);
  layouts();
  const film=({lanes:"housing",dense:"housing",courts:"housing",homes:"homes",survey:"survey",
    tower:"woodland",tiandi:"diversion",han:"waterfront",plaza:"roundabout"})[id];
  $("films").href=film?"films.html#"+film:"films.html";
  view.load(run.s.w,Number($("quality").value));
  prior=performance.now();acc=0;frames=fps=0;epoch=prior;paused=!autoplay;ready=true;dirty=true;
  $("notice").hidden=true;$("loading").hidden=true;
  view.angles[0]=view.angles[1]=0;
  mini.reset();sync();refresh();
}
const yieldUI=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
async function boot(autoplay=false){
  const generation=++loadID;
  try{
    ready=false;paused=true;guide();audio.update(null,false);
    for(const name of ["mode","play","quality","random","details","study","scene","layout","shuffle","gate","reset","auto"])$(name).disabled=true;
    for(const b of document.querySelectorAll("[data-v]"))b.disabled=true;
    $("loading").hidden=false;$("retry").hidden=true;$("progress").hidden=false;
    $("progress").value=actors?20:74;say("phase",local("载入场景材质","Loading materials"));
    await yieldUI();
    if(generation!==loadID)return;
    if(!actors){
      actors={base:models.entries.map(loadActor),local:models.specialized.map(specialist)};
      if(!actors.local.length){
        $("mode").value="guard";
        for(const opt of $("mode").options)opt.disabled=opt.value.startsWith("local-");
      }
    }
    if(!view)view=await liveView($("fpv"));
    $("progress").value=87;say("phase",local("构建障碍与传感器","Building obstacles and sensors"));
    await yieldUI();
    if(generation!==loadID)return;
    fresh(autoplay);view.draw(run.s);prior=epoch=performance.now();
    for(const name of ["mode","quality","details","study","scene","layout","shuffle","reset","auto"])$(name).disabled=false;
    for(const b of document.querySelectorAll("[data-v]"))b.disabled=false;
  }catch(e){error(e)}
}
function refresh() {
  const s=run.s;
  $("clock").dataset.frame=s.frame;
  $("count").dataset.decisions=s.ticks;
  say("clock",clock(s.time));say("speed",norm(s.v).toFixed(1));
  say("height",(s.p[1]-ground(s.w,s.p[0],s.p[2])).toFixed(1));
  say("dist",distance(s.p,s.goal).toFixed(1));say("gap",metres(s.free));
  $("gap").classList.toggle("warn",s.free<1);
  say("min",metres(Number.isFinite(s.minFree)?s.minFree:s.free)+" m");
  say("hits",run.collisions);say("count",s.interventions+" / "+s.ticks);
  say("heading",String(Math.round((s.yaw*180/Math.PI+450)%360)%360).padStart(3,"0")+"°");
  say("summary",local("已到达 ","Reached ")+run.arrivals+"   ·   "+local("航程 ","")+s.distance.toFixed(0)+" m");
  say("fps",fps&&!paused?fps+" FPS":"");
  mini.paint();
}
function tick(t) {
  requestAnimationFrame(tick);
  const dt=Math.max(0,Math.min(.15,(t-prior)/1000));prior=t;
  if(!ready||document.hidden)return;
  try{
    if(!paused) {
      acc+=dt;
      const old=run.s.goalId,closed=run.s.w.closed;
      while(acc>=DT&&!paused){
        run.tick();acc-=DT;
        if(run.s.status!=="flying"){
          run.verdict=experiments?.verify(run)||"";
          const cause=run.s.collision?" · "+collisionNames[run.s.collision.kind]:"";
          paused=true;sync();notice(stateName(run.s)+translate(cause)+run.verdict,run.s.status!=="arrived");
        }
      }
      $("clock").dataset.frame=run.s.frame;
      $("count").dataset.decisions=run.s.ticks;
      if(run.s.goalId!==old&&!paused){sync();notice((run.trial?local("实验改点 · ","Trial target · "):local("已到达 · 新目标 ","Arrived · Next target "))+run.s.goalId)}
      if(closed!==run.s.w.closed&&!paused){sync();notice(run.s.w.closed?local("实验封路 · 中街","Road closed"):local("实验恢复通行 · 中街","Road reopened"))}
      dirty=true;
      if(t-epoch>=1000){fps=Math.round(frames*1000/(t-epoch));frames=0;epoch=t}
    }
    audio.update(run.s,!paused);
    if(dirty){
      view.draw(run.s);frames++;dirty=false;
      if(paused||t-lastPaint>80){refresh();lastPaint=t}
    }
  }catch(e){error(e)}
}
$("scene").onchange=()=>{chosenTrial=null;layout=0;boot()};
$("reset").onclick=()=>boot();
$("layout").onchange=()=>{chosenTrial=null;layout=Number($("layout").value);boot()};
$("shuffle").onclick=()=>{
  chosenTrial=null;
  const n=layoutsCount();
  layout=(Math.max(0,layout)+1+Math.floor(Math.random()*(n-1)))%n;
  boot();
};
$("gate").onclick=()=>{
  if(!ready||!run.toggleGate)return;
  const outcome=run.toggleGate();
  notice(outcome.message,!outcome.ok);
  if(outcome.ok){release();dirty=true;sync();refresh()}
};
$("retry").onclick=()=>location.reload();
$("play").onclick=()=>{paused=!paused;prior=epoch=performance.now();frames=0;fps=0;sync();refresh()};
$("auto").onchange=()=>{if(ready){release();run.continuous=$("auto").checked;run.event("连续巡航",{on:run.continuous});sync()}};
$("mode").onchange=()=>{
  if(ready){release();run.select(...controller());sync();refresh();notice(local("控制器已更新","Controller updated"))}
};
let desiredQuality=Number($("quality").value);
let refinement;
$("quality").onchange=async()=>{
  if(!ready)return;
  const value=+$("quality").value;
  if(value===2){
    const generation=loadID;
    $("quality").value=String(desiredQuality);
    $("quality").disabled=true;
    try{
      if(!globalThis.flightLoaded("full")){
        notice(local("下载高清材质","Loading HD textures"));
        await globalThis.flightLoad("full",(n,total)=>{
          if(generation===loadID)notice(local("高清材质 · ","HD textures · ")+Math.floor(n/total*100)+"%");
        });
        if(generation!==loadID)return;
      }
      refinement??=refineTextures().finally(()=>{refinement=null});
      await refinement;
      if(generation!==loadID)return;
      $("quality").value=String(value);
      notice(local("高清材质已载入","HD textures loaded"));
    }catch(e){
      if(generation===loadID)notice(local("高清材质载入失败，可重新选择精细画质","HD textures failed. Select High to retry."),true);
      return;
    }finally{if(ready&&generation===loadID)$("quality").disabled=false}
  }
  desiredQuality=value;
  try{view.load(run.s.w,value);dirty=true;prior=performance.now()}catch(e){error(e)}
};
$("random").onclick=()=>choose();
$("zoomIn").onclick=()=>mini.magnify(1.45);
$("zoomOut").onclick=()=>mini.magnify(1/1.45);
$("bounds").onclick=()=>mini.reset();$("locate").onclick=()=>mini.center();
$("expand").onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $("fpv").parentNode.requestFullscreen()}
  catch{notice(local("当前浏览器不支持全屏","Full screen unavailable"),true)}
};
function setCap(value){
  cap=value;
  for(const b of document.querySelectorAll("[data-v]"))b.setAttribute("aria-pressed",String(Number(b.dataset.v)===cap));
}
for(const btn of document.querySelectorAll("[data-v]"))btn.onclick=()=>{
  if(!ready||Number(btn.dataset.v)===cap)return;
  setCap(Number(btn.dataset.v));
  release();run.s.cap=cap;run.event("切换限速",{cap});sync();
};
function modal(method,study=false){
  if(!run&&!method)return;
  wasFlying=!paused;paused=true;
  $("method").hidden=!method;$("report").hidden=method||study;$("experiment").hidden=!study;
  say("title",study?local("独立测试与复跑","Independent trials"):method?local("研究说明","About the study"):local("飞行详情","Flight details"));
  if(study)experiments.update();
  if(!method&&!study) {
    const r=snapshot(run);
    const dl=$("stats");dl.replaceChildren();
    for(const [key,v] of Object.entries({"已到达":r.arrivals,"途中改点":r.changed,"平均速度":r.meanSpeed.toFixed(2)+" m/s",
      "最高速度":r.peak.toFixed(2)+" m/s","干预率":(r.interventions/Math.max(1,r.decisions)*100).toFixed(1)+"%","异常目标":r.invalid,
      "任务失败":r.failed,"最小净空":metres(r.minFree)+" m","总决策":r.decisions,
      "训练步数":r.model?r.model.steps.toLocaleString():"无","控制周期":"100 ms","积分频率":"60 Hz"})){
      const pair=document.createElement("div"),term=document.createElement("dt"),val=document.createElement("dd");
      term.textContent=translate(key);val.textContent=translate(v);pair.append(term,val);dl.append(pair);
    }
    $("events").replaceChildren(...r.events.slice(-60).reverse().map(e=>{
      const li=document.createElement("li");
      li.textContent=clock(e.time)+"."+Math.floor((e.time%1)*10+1e-6)+"   "+translate(e.label)+(e.hit?" · "+translate(collisionNames[e.hit.kind]):"");
      return li;
    }));
    trace(r.logs,r.status);
  }
  $("panel").showModal();
  $("panel").scrollTop=0;
}
$("study").onclick=async()=>{
  if(!ready)return;
  const id=loadID;
  if(!experiments){
    $("study").disabled=true;
    try{
      if(!globalThis.flightLoaded("study")){
        notice(local("载入独立测试记录","Loading independent trials"));
        await globalThis.flightLoad("study",(n,total)=>{
          if(id===loadID)notice(local("实验档案 · ","Trial archive · ")+Math.floor(n/total*100)+"%");
        });
      }
      if(id!==loadID)return;
      actors={base:models.entries.map(loadActor),local:models.specialized.map(specialist)};
      experiments=inspector(launch);
    }catch(e){if(id===loadID)notice(local("实验档案加载失败，可重试 · ","Could not load trial archive · ")+e.message,true);return}
    finally{if(ready&&id===loadID)$("study").disabled=false}
  }
  if(!$("panel").open)modal(false,true);
};
$("details").onclick=()=>modal(false);$("about").onclick=()=>modal(true);
$("close").onclick=()=>$("panel").close();
$("panel").onclose=()=>{if(wasFlying)paused=false;prior=performance.now();if(ready)sync()};
$("download").onclick=()=>{
  const r=snapshot(run);
  if(run.s.w.layoutType){
    r.scene=run.s.w.profile==="homes"?"homes":"dense";
    r.layoutType=run.s.w.layoutType;
    r.originalBuildings=run.s.w.originalBuildings;
    r.buildings=run.s.w.buildings.length;
    r.newPassages=run.s.w.passages.length;
  }
  if(!r.layoutType&&["survey","courts"].includes(r.profile))r.scene=r.profile;
  r.audit=interventions(r.logs);
  const url=URL.createObjectURL(new Blob([JSON.stringify(r)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="flight-"+run.s.w.id+"-"+Date.now()+".json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
const fpv=$("fpv");
fpv.onpointerdown=e=>{
  if(!ready)return;fpv.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,...view.angles];
};
fpv.onpointermove=e=>{
  if(!drag)return;
  view.angles[0]=drag[2]-(e.clientX-drag[0])*.004;view.angles[1]=clamp(drag[3]+(e.clientY-drag[1])*.004,-1.1,1.1);dirty=true;
};
fpv.onpointerup=fpv.onpointercancel=()=>{drag=null;if(view){view.angles[0]=view.angles[1]=0;dirty=true}};
fpv.addEventListener("webglcontextlost",e=>{e.preventDefault();error(Error(local("显卡上下文中断","WebGL context lost")))});
new ResizeObserver(()=>{if(ready){view.resize();mini.paint();dirty=true}}).observe(fpv.parentNode);
requestAnimationFrame(tick);
boot();
