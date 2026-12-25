import {interventions} from "./interventions.mjs";
import {english,local} from "../flight-copy.mjs";

const $=id=>document.getElementById(id);
const fmt=v=>Number.isFinite(v)?v.toFixed(2):"—";
const vector=v=>v.map(fmt).join("  ");

// Rotate the 16 sectors so that the centre column points to the active
// waypoint. Brighter cells denote closer obstacles, not raw image pixels.
function beams(obs){
  const ctx=$("sweep").getContext("2d");
  ctx.clearRect(0,0,720,130);
  ctx.font="17px Consolas, Microsoft YaHei";
  ctx.textAlign="center";ctx.textBaseline="middle";
  for(const [i,label] of [[0,"后"],[4,"左"],[8,"前"],[12,"右"]]){
    ctx.fillStyle="#a9bfbd";ctx.fillText(local(label,["Rear","Left","Ahead","Right"][i/4]),90+39*i,17);
  }
  for(let row=0;row<3;row++){
    const y=34+row*31;
    ctx.fillStyle="#b6c6c7";ctx.fillText((english()?["High","Mid","Low"]:["上","中","下"])[row],33,y+13);
    for(let i=0;i<16;i++){
      const strength=obs[16+(2-row)*16+(i+8)%16];
      const r=Math.round(37+212*strength),g=Math.round(58+112*strength),b=Math.round(62+29*strength);
      ctx.fillStyle="rgb("+[r,g,b].join(",")+")";
      ctx.fillRect(72+39*i,y,36,27);
    }
    ctx.strokeStyle="#77ead7";ctx.lineWidth=1.5;ctx.strokeRect(72+39*8,y,36,27);
  }
}
export function trace(logs,terminal) {
  const stats=interventions(logs);
  const {segments,decisions,edits,retained,longest,clearance,progress,contactForecast,filtered}=stats;
  const range=$("tickIndex");
  range.min=0;range.max=Math.max(0,decisions-1);
  $("trace").open=false;
  $("trace").hidden=!decisions;
  $("audit").textContent=english()?(decisions?
    retained+" unchanged · "+edits+" overrides in "+segments.length+" segments"+(edits?" · longest: "+longest+" ticks":""):"No decisions yet"):decisions?
    "执行原指令 "+retained+" 次，自动改写 "+edits+" 次，共 "+segments.length+" 段"+
    (edits?"，最长 "+longest+" 个周期。":"。"):"暂无控制记录";
  $("breakdown").textContent=english()?"Clearance: "+clearance+" · Progress or vertical speed: "+progress+" · Predicted contacts before filtering: "+contactForecast:filtered?"净空 "+clearance+" 次 · 进展或垂直速度 "+progress+
    " 次 · 改写前预测接触 "+contactForecast+" 次":"";
  $("breakdown").hidden=!filtered;
  const c=$("chart").getContext("2d");
  const chart=i=>{
    const start=Math.max(0,Math.min(i-149,logs.length-300)),tail=logs.slice(start,start+300);
    c.clearRect(0,0,720,165);c.strokeStyle="#3b4b4d";c.fillStyle="#b9c8c6";c.font="16px Consolas";
    for(let j=0;j<=4;j++){c.fillText(j,11,151-j*34);c.fillRect(34,146-j*34,674,.28)}
    c.beginPath();c.strokeStyle="#6deacd";c.lineWidth=3;
    tail.forEach((d,k)=>c.lineTo(36+k*2.22,146-d.clearance*34));c.stroke();
    c.fillStyle="#ffbd75";
    tail.forEach((d,k)=>{if(d.reason)c.fillRect(35+k*2.22,155,2.3,5)});
    if(terminal==="collision"&&tail.length&&start+tail.length===logs.length){
      c.fillStyle="#f17760";c.beginPath();c.arc(36+tail.length*2.22,146,4,0,2*Math.PI);c.fill();
    }
    if(!tail.length){$("chartSpan").textContent="";return}
    $("chartSpan").textContent=tail[0].t.toFixed(1)+"–"+tail.at(-1).t.toFixed(1)+" s";
    if($("trace").open){
      c.fillStyle="#f0f4f4";c.fillRect(35+(i-start)*2.22,8,2,146);
    }
  };
  if(!decisions){chart(0);return stats}
  const show=i=>{
    const d=logs[i],v=d.reason==="clearance"?local("净空","Clearance"):d.reason?local("进展或垂直速度","Progress or vertical speed"):local("原指令","Unchanged");
    range.value=String(i);
    const model=d.model?"PPO · "+d.model.seed:local("几何","Geometric");
    $("instant").textContent=d.t.toFixed(1)+" s · "+model+" · "+v;
    $("instant").classList.toggle("intervention",!!d.reason);
    $("neural").textContent=d.model?vector(d.action):local("无网络输出","No network output");
    $("request").textContent=vector(d.raw);
    $("issued").textContent=vector(d.cmd);
    $("prediction").textContent=Number.isFinite(d.rawFree)?
      fmt(d.rawFree)+" → "+fmt(d.free)+local(" m   /   阈值 "," m   /   Limit ")+fmt(d.safe)+" m":local("未启用","Off");
    $("actual").textContent=fmt(d.clearance)+" m";
    const prev=segments.findLast(s=>s.start<i),next=segments.find(s=>s.start>i);
    $("prevEdit").disabled=!prev;$("nextEdit").disabled=!next;
    $("prevEdit").onclick=()=>show(prev.start);
    $("nextEdit").onclick=()=>show(next.start);
    chart(i);beams(d.obs);
  };
  range.oninput=()=>show(Number(range.value));
  $("trace").ontoggle=()=>chart(Number(range.value));
  show(decisions-1);
  return stats;
}
