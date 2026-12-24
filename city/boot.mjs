// Use separate scripts, not dynamic code evaluation, to keep local HTTP
// content-security policy and offline launch compatible.
const parts=FLIGHT_PARTS.slice(),program=parts.pop();
const local=location.protocol==="file:",phase=document.getElementById("phase");
const progress=document.getElementById("progress"),retry=document.getElementById("retry");
const bytes=parts.reduce((n,row)=>n+row.size,0);
let done=0,cursor=0,stopped=false;
globalThis.flightParts=Object.create(null);
retry.onclick=()=>location.reload();
function load(item,attempt){
  return new Promise((resolve,reject)=>{
    const tag=document.createElement("script");
    tag.async=true;
    tag.src=item.path+(attempt?"&retry="+attempt:"");
    if(!local)tag.integrity=item.integrity;
    const slow=setTimeout(()=>{
      if(!stopped){
        retry.hidden=false;
        phase.textContent="下载较慢 · 已载入 "+Math.floor(done/bytes*100)+"%";
      }
    },15000);
    // A late duplicate data pack is idempotent; never start the simulation
    // twice if the external program itself is still loading.
    const timeout=item===program?null:setTimeout(()=>finish(false),45000);
    const finish=ok=>{
      clearTimeout(slow);clearTimeout(timeout);
      tag.onload=tag.onerror=null;
      tag.remove();
      if(ok)resolve();else reject(Error(item.path.split("?")[0].split("/").at(-1)));
    };
    tag.onload=()=>finish(true);
    tag.onerror=()=>finish(false);
    document.head.appendChild(tag);
  });
}
async function get(item){
  for(let i=0;i<3;i++){
    try{await load(item,i);return}
    catch(e){
      if(local||i===2)throw e;
      await new Promise(resolve=>setTimeout(resolve,(i+1)*650));
    }
  }
}
async function worker(){
  while(cursor<parts.length&&!stopped){
    const item=parts[cursor++];
    await get(item);
    if(stopped)return;
    done+=item.size;
    phase.textContent="场景与策略 · "+(done/1e6).toFixed(1)+" / "+(bytes/1e6).toFixed(1)+" MB";
    progress.value=5+Math.round(62*done/bytes);
  }
}
async function start(){
  phase.textContent="载入场景与策略";
  await Promise.all(Array.from({length:4},worker));
  retry.hidden=true;
  progress.value=69;phase.textContent="载入三维引擎";
  await get(program);
}
start().catch(e=>{
  stopped=true;
  phase.textContent=(local?"请检查项目文件是否完整":"资源下载失败")+" · "+e.message;
  retry.hidden=false;progress.hidden=true;
  document.getElementById("play").disabled=true;
});
