import {checkTrial} from "./trial.mjs";
import {local,translate} from "../flight-copy.mjs";
import getTest from "../../reports/fpv/test/index.json";
import getExtra from "../../reports/fpv/additional/index.json";
import config from "./config.json";
import protocol from "./district-protocol.json";
import {venues} from "./districts.mjs";
import archives from "selected:trials";
import models from "selected:all";

const $=name=>document.getElementById(name);
const status={arrived:"到达",collision:"碰撞",timeout:"超时",unreachable:"无路"};
const pct=n=>(100*n).toFixed(1)+"%";
const fields=["testScene","testMap","testCase","testSpeed","testSeed","testMode"];
function options(name,values){
  const el=$(name),prev=el.value;
  const pairs=Array.isArray(values)?values.map(x=>[String(x),x]):Object.entries(values);
  el.replaceChildren(...pairs.map(([key,title])=>new Option(translate(String(title)),key)));
  if(pairs.some(([key])=>key===prev))el.value=prev;
}
const groups={
  test_tower:"标准林地",test_han:"汉街街道",additional_tower:"密林压力",additional_plaza:"光谷环岛",additional_tiandi:"光谷商街"
};
const kinds={direct:"远目标",reverse:"反向改点",cross:"连续三次改点",tight:"近障目标",encounter:"动态交会"};
const special={tower:"移动通道",han:"往返水岸",plaza:"跨岛改点",tiandi:"途中封路",lanes:"楼群穿巷"};

export function inspector(start) {
  const test=getTest(),extra=getExtra();
  const names={};
  const scenes={};
  if(archives){
    for(const id of protocol.profiles)scenes["district_"+id]=venues[id][0]+" · "+special[id];
  }
  function translateTrials(){
    for(const o of $("mode").options)names[o.value]=o.text;
    options("testScene",{...scenes,...groups});
    configure();
  }
  translateTrials();
  options("testSpeed",config.speed_caps);
  options("testSeed",config.seeds);
  function configure(){
    const [split,id]=$("testScene").value.split("_");
    const next=split==="district";
    $("scope").hidden=!next;
    options("testCase",next?{opposite:"跨区",switch:"三次改点",near:"近障目标",special:special[id]}:kinds);
    options("testMap",next?protocol.maps:config.test_maps);
    options("testMode",Object.fromEntries(Object.entries(names).filter(([key])=>next||!key.startsWith("local-"))));
  }
  function read(){
    const [split,id]=$("testScene").value.split("_");
    const map=+$("testMap").value,cap=+$("testSpeed").value,name=$("testCase").value;
    const control=$("testMode").value,mode=control.replace(/^local-/,"");
    const seed=mode==="geo"?0:+$("testSeed").value;
    const profile=split==="district"?"district":split==="test"?"benchmark":"field";
    const key=[id,map,name,cap,mode,seed].join(".");
    const source=split==="district"?(control.startsWith("local-")?archives.local:archives.base):split==="test"?test:extra;
    const expected=source.results[key];
    if(!expected)throw Error("未找到归档任务 "+key);
    return {split,id,map,cap,name,mode,control,seed,profile,key,expected};
  }
  function table({split,id,cap}){
    if(split==="test")return ["主试验",test.methods];
    if(split==="additional")return ["压力试验",extra.methods];
    const scope=$("scope").value;
    const pick=x=>scope==="all"?x.methods:scope==="scene"?x.scenes[id]:x.speeds[id+"."+cap];
    const local=pick(archives.local);
    const label=scope==="all"?"五类街区":translate(venues[id][0])+(scope==="speed"?" "+cap+" m/s":"");
    // The two releases repeat the same geometric run. Count it just once.
    return [label,{"local-guard":local.guard,"local-guided":local.guided,...pick(archives.base)}];
  }
  function update(){
    const task=read();
    $("testSeed").disabled=task.mode==="geo";
    const [result,time,free,count]=task.expected;
    $("expected").textContent=local("归档：","Archived: ")+translate(status[result])+" · "+time.toFixed(2)+local(" s · 净空 "," s · Clearance ")+free.toFixed(3)+local(" m · 干预 "," m · Overrides ")+count;
    const [label,methods]=table(task);
    const countRows=Object.values(methods).reduce((a,r)=>a+r[0],0);
    $("testHeading").textContent=translate(label)+" · "+countRows.toLocaleString("en-GB")+local(" 回合"," runs");
    $("testTable").replaceChildren();
    for(const [kind,[n,success,collision,assist]] of Object.entries(methods)){
      const row=document.createElement("tr");
      if(kind===task.control)row.classList.add("picked");
      for(const value of [names[kind],n,pct(success),pct(collision),pct(assist)]){
        const td=document.createElement("td");td.textContent=value;row.append(td);
      }
      $("testTable").append(row);
    }
  }
  function choose(values){
    $("testScene").value=values[0];
    configure();
    fields.forEach((name,i)=>{$(name).value=values[i]});
    update();
  }
  const task=id=>["district_"+id,protocol.maps[0],"special",11,models.localSeed,"local-guard"];
  const data={
    housing:task("lanes"),diversion:task("tiandi"),river:task("han"),roundabout:task("plaza"),
    encounter:["test_tower",41002,"encounter",11,117,"guard"],
    hit:["test_han",41009,"cross",5,359,"shield"],
    stuck:["test_han",41001,"direct",5,117,"shield"]
  };
  $("examples").onchange=()=>{
    if(data[$("examples").value])choose(data[$("examples").value]);
  };
  $("scope").onchange=update;
  for(const key of fields)$(key).onchange=()=>{
    $("examples").value="custom";
    if(key==="testScene")configure();
    update();
  };
  $("launchTest").onclick=()=>start(read());
  if(!archives){
    for(const opt of $("examples").options)if(data[opt.value]?.[0].startsWith("district"))opt.disabled=true;
    $("examples").value="encounter";
  }
  choose(data[$("examples").value]);
  const verdict=ok=>ok?local(" · 与归档一致"," · Matches archive"):local(" · 与归档不同"," · Archive differs");
  return {
    update,
    translate:translateTrials,
    verdict:run=>verdict(checkTrial(run,run.trial.expected)),
    verify(run){
      if(!run.trial)return "";
      const ok=checkTrial(run,run.trial.expected);
      run.event(ok?"复算与归档一致":"复算与归档不同",{trial:run.trial.key,expected:run.trial.expected});
      return verdict(ok);
    }
  };
}
