// Data packs are classic scripts locally, JSON payloads over HTTP. Loading
// never evaluates a string. The same bytes work under the local server CSP.
import {setupLanguage} from "./language.mjs";
setupLanguage();
const en=document.documentElement.lang==="en-GB";
const list=FLIGHT_PARTS,offline=location.protocol==="file:";
const $=id=>document.getElementById(id);
const phase=$("phase"),progress=$("progress"),retry=$("retry");
const program=list.find(p=>p.group==="program");
const state=globalThis.flightParts=Object.create(null);
const views=new Map(),inFlight=new Map(),finished=new Set();
const toast=msg=>{phase.textContent=msg};
const register=values=>{
  for(const [k,v] of Object.entries(values))state[k]=v;
};
globalThis.registerFlightData=register;
retry.onclick=()=>location.reload();

function script(item,url){
  return new Promise((resolve,reject)=>{
    const tag=document.createElement("script");
    tag.async=true;tag.src=url;
    if(!offline)tag.integrity=item.integrity;
    const slow=item!==program?null:setTimeout(()=>{
      retry.hidden=false;toast(en?"Still loading the 3D engine":"三维引擎下载较慢，正在等待");
    },22000);
    const finish=ok=>{
      clearTimeout(slow);
      tag.onload=tag.onerror=null;tag.remove();
      if(ok)resolve();else reject(Error(item.path.split("?")[0].split("/").at(-1)));
    };
    tag.onload=()=>finish(true);tag.onerror=()=>finish(false);
    document.head.appendChild(tag);
  });
}
async function request(item,url,mark){
  const controller=new AbortController();
  let timer=null;
  const reset=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(),40000);
  };
  try{
    reset();
    const res=await fetch(url,{signal:controller.signal});
    if(!res.ok||!res.body)throw Error("HTTP "+res.status);
    const reader=res.body.getReader(),data=new Uint8Array(item.size);
    let used=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      reset();
      if(used+value.length>item.size)throw Error(en?"Unexpected file size":"资源长度不匹配");
      data.set(value,used);used+=value.length;mark(used);
    }
    if(used!==item.size)throw Error(en?"Incomplete file":"文件不完整");
    const digest=await crypto.subtle.digest("SHA-256",data);
    if("sha256-"+btoa(String.fromCharCode(...new Uint8Array(digest)))!==item.integrity)
      throw Error(en?"Integrity check failed":"文件校验失败");
    const source=new TextDecoder().decode(data);
    const prefix="globalThis.registerFlightData(";
    if(!source.startsWith(prefix)||!source.endsWith(");\n"))throw Error(en?"Invalid data":"数据格式不符");
    register(JSON.parse(source.slice(prefix.length,-3)));
  }finally{clearTimeout(timer)}
}
async function get(item,mark){
  for(let attempt=0;attempt<3;attempt++){
    const url=item.path+(attempt?"&retry="+attempt:"");
    try{
      if(offline||item===program||!globalThis.crypto?.subtle)await script(item,url);
      else await request(item,url,mark);
      mark(item.size);return;
    }catch(e){
      if(offline||attempt===2)throw Error(item.path.split("?")[0].split("/").at(-1)+" · "+e.message);
      await new Promise(resolve=>setTimeout(resolve,(attempt+1)*500));
    }
  }
}
function pack(group,onProgress){
  if(finished.has(group))return Promise.resolve();
  if(inFlight.has(group))return inFlight.get(group);
  const queue=list.filter(p=>p.group===group);
  let cursor=0,failure;
  const bytes=queue.reduce((n,p)=>n+p.size,0);
  const loads=new Map();
  async function worker(){
    while(cursor<queue.length&&!failure){
      const item=queue[cursor++];
      if(views.has(item.path))continue;
      try{
        await get(item,n=>{
          if(failure)return;
          loads.set(item.path,n);
          const actual=queue.reduce((total,p)=>total+(views.has(p.path)?p.size:loads.get(p.path)||0),0);
          onProgress?.(actual,bytes);
        });
      }catch(e){failure??=e;return}
      views.set(item.path,true);
    }
  }
  const pending=Promise.all(Array.from({length:5},worker)).then(()=>{
    if(failure)throw failure;
    finished.add(group);
  })
    .finally(()=>inFlight.delete(group));
  inFlight.set(group,pending);
  return pending;
}
globalThis.flightLoad=pack;
globalThis.flightLoaded=group=>finished.has(group);
async function start(){
  toast("载入场景与策略");
  if(!offline){
    const tag=document.createElement("link");
    tag.rel="preload";tag.as="script";tag.href=program.path;tag.integrity=program.integrity;
    document.head.appendChild(tag);
  }
  const pace=(n,total)=>{
    toast((en?"Scene and policy · ":"场景与策略 · ")+(n/1e6).toFixed(2)+" / "+(total/1e6).toFixed(2)+" MB");
    progress.value=5+Math.round(59*n/total);
  };
  const slow=setTimeout(()=>{retry.hidden=false},24000);
  try{
    await Promise.all([pack("core",pace),...(offline?[pack("study"),pack("full")]:[pack("preview")])]);
    retry.hidden=true;progress.value=68;toast(en?"Loading 3D engine":"载入三维引擎");
  }finally{clearTimeout(slow)}
  await get(program,()=>{});
}
start().catch(e=>{
  toast((en?(offline?"Check the project files":"Download failed"):(offline?"请检查项目文件是否完整":"资源下载失败"))+" · "+e.message);
  retry.hidden=false;progress.hidden=true;
  $("play").disabled=true;
});
