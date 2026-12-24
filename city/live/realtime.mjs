// Unaccelerated interactive endurance, independent of the fixed-step exporter.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {spawn} from "node:child_process";
import {resolve} from "node:path";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {gzipSync} from "node:zlib";
import {root,report,json,checksum} from "./models.mjs";
import {interventions} from "./interventions.mjs";

const quick=process.argv.includes("--quick");
const scene=process.argv.find(v=>v.startsWith("--scene="))?.slice(8)||"tower";
const quality=Number(process.argv.find(v=>v.startsWith("--quality="))?.slice(10)??1);
const url=process.env.APP_URL||new URL("../../docs/index.html",import.meta.url).href;
const forSeconds=quick?15:600;
const dir=quick?resolve(root,"runs/live"):resolve(report,"realtime");
const name=scene+"-"+quality;
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",
  args:["--enable-gpu","--use-angle=d3d11","--force-high-performance-gpu","--ignore-gpu-blocklist"]});
const gpu=spawn("nvidia-smi",["--query-gpu=memory.used,utilization.gpu,temperature.gpu","--format=csv,noheader,nounits","-lms","2000"],{windowsHide:true});
gpu.on("error",()=>{});
const gpuRows=[];
let buffer="";
gpu.stdout.on("data",chunk=>{
  buffer+=chunk;
  const lines=buffer.split(/\r?\n/);
  buffer=lines.pop();
  for(const line of lines){
    const values=line.split(",").map(Number);
    if(values.length===3&&values.every(Number.isFinite))gpuRows.push(values);
  }
});
function stats(xs){
  if(!xs.length)return null;
  const sorted=xs.slice().sort((a,b)=>a-b);
  const q=p=>sorted[Math.ceil(p*xs.length)-1];
  return {n:xs.length,mean:xs.reduce((a,b)=>a+b,0)/xs.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)};
}
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
  await page.exposeFunction("measure",data=>console.log(data.clock,data.state,data.flight,
    data.ticks,data.fps,data.heapMiB,"MiB"));
  await page.goto(url);
  await page.locator("#loading").waitFor({state:"hidden",timeout:60000});
  await page.locator("#scene").selectOption(scene);
  await page.locator("#loading").waitFor({state:"hidden",timeout:60000});
  await page.locator("#quality").selectOption(String(quality));
  assert.equal(await page.locator("#auto").isChecked(),true);
  await page.locator("#play").click();
  const measurement=await page.evaluate(async ms=>{
    const el=id=>document.getElementById(id),txt=id=>el(id).innerText;
    const frame=()=>new Promise(r=>requestAnimationFrame(r));
    const gl=el("fpv").getContext("webgl2");
    const ext=gl.getExtension("WEBGL_debug_renderer_info");
    const gpu=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
    const samples=[],dt=[];
    const start=await frame();
    let prev=start,checkpoint=0,hidden=0;
    do{
      const t=await frame();
      dt.push(t-prev);prev=t;
      if(document.hidden)hidden++;
      const state=txt("state");
      const stop=state!=="导航中"||!el("loading").hidden||gl.isContextLost();
      if(t-start>=checkpoint||stop||t-start>=ms){
        const sample={wall:(t-start)*.001,clock:txt("clock"),state,fps:txt("fps"),ticks:txt("count"),
          flight:txt("summary"),speed:txt("speed"),gap:txt("min"),model:txt("model"),
          heapMiB:Math.round((performance.memory?.usedJSHeapSize||0)/1048576)};
        samples.push(sample);
        window.measure(sample);
        checkpoint+=30000;
      }
      if(stop)break;
    }while(prev-start<ms);
    if(txt("state")==="导航中")el("play").click();
    return {seconds:(prev-start)*.001,hidden,gpu,samples,dt,surface:[el("fpv").width,el("fpv").height]};
  },forSeconds*1000);
  await page.screenshot({path:resolve(dir,name+".jpg"),quality:91});
  await page.locator("#details").click();
  const download=page.waitForEvent("download");
  await page.locator("#download").click();
  const info=JSON.parse(readFileSync(await (await download).path(),"utf-8"));
  const {dt,seconds,...measure}=measurement;
  const trace=resolve(dir,name+".json.gz");
  writeFileSync(trace,gzipSync(JSON.stringify(info)));
  const {logs,events,targets,history,audit,...outcome}=info;
  const delta=logs.slice(1).map((d,i)=>Math.hypot(...d.x.map((x,j)=>x-logs[i].x[j])));
  const metric={...measure,viewport:[1440,900],browser:browser.version(),quality,
    fps:dt.length/seconds,dtMs:stats(dt),simulationSeconds:info.elapsed,clockRatio:info.elapsed/seconds,
    slow25:dt.filter(t=>t>25).length,slow50:dt.filter(t=>t>50).length,wallSeconds:seconds,
    policyWallHz:info.decisions/seconds,physicsWallHz:info.elapsed*60/seconds,
    inferenceMs:stats(logs.map(d=>d.inferenceMs)),deviceMiB:stats(gpuRows.map(r=>r[0])),
    gpuUtilization:stats(gpuRows.map(r=>r[1])),gpuTemperature:stats(gpuRows.map(r=>r[2])),
    maxDisplacementPerDecision:Math.max(...delta),targetCount:targets.length,errors,
    traceSHA256:checksum(trace),bundleSHA256:checksum(resolve(root,"docs/city/flight.js")),
    completed:seconds>=forSeconds&&info.status==="flying"&&errors.length===0,outcome};
  json(resolve(dir,name+".json"),metric);
  console.log(name,info.status,info.elapsed,metric.fps.toFixed(2),metric.dtMs.p95,metric.dtMs.p99,
    info.arrivals,info.interventions,metric.deviceMiB?.max);
  assert.equal(logs.length,info.decisions);
  assert.equal(logs[0].t,0);
  assert.ok(logs.every((d,i)=>Math.abs(d.t-i/10)<1e-6&&d.model.seed===info.model.seed&&d.obs.length===72));
  assert.ok(metric.maxDisplacementPerDecision<1.28);
  assert.deepEqual(interventions(logs),audit);
  assert.equal(events.filter(e=>e.label==="任务开始").length,1);
  assert.equal(info.arrivals+1,targets.length);
  assert.equal(metric.hidden,0);
  assert.deepEqual(errors,[]);
  assert.ok(metric.completed,"Run ended early; the trace has been retained.");
}finally{
  gpu.kill();
  await browser.close();
}
