import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {spawn} from "node:child_process";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {root,report,checksum} from "./models.mjs";

const quick=process.argv.includes("--quick"),native=process.argv.includes("--native");
const fullscreen=process.argv.includes("--fullscreen"),studio=process.argv.includes("--studio")||fullscreen;
const districts=process.argv.includes("--districts");
const output=quick?join(root,"runs/live"):report;
const res=studio?[1920,1080]:[1440,900];
const name="timing-"+res[0]+(native?"-native":"")+(fullscreen?"-fullscreen":"")+(districts?"-districts":"");
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",
  args:native?[]:["--enable-gpu","--ignore-gpu-blocklist","--use-angle=d3d11","--force-high-performance-gpu"]});
const samples=[];
const gpu=spawn("nvidia-smi",["--query-gpu=memory.used,utilization.gpu,power.draw,temperature.gpu","--format=csv,noheader,nounits","-lms","350"],{windowsHide:true});
gpu.on("error",()=>{});
let buffer="";
gpu.stdout.on("data",chunk=>{
  buffer+=chunk;
  const lines=buffer.split(/\r?\n/);
  buffer=lines.pop();
  for(const line of lines){
    const values=line.split(",").map(Number);
    if(values.length===4&&Number.isFinite(values[0]))samples.push(values);
  }
});
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
function stats(xs){
  if(!xs.length)return null;
  const sorted=xs.slice().sort((a,b)=>a-b);
  const pct=x=>sorted[Math.max(0,Math.ceil(x*sorted.length)-1)];
  return {n:xs.length,average:mean(xs),p50:pct(.50),p95:pct(.95),p99:pct(.99),max:pct(1)};
}
const run={browser:browser.version(),viewport:res,forced:!native,fullscreen,rows:[],
  bundleSHA256:checksum(join(root,"docs/city/flight.js"))};
mkdirSync(output,{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:res[0],height:res[1]},acceptDownloads:true});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",e=>{if(e.type()==="error")errors.push(e.text())});
  const url=new URL("../../docs/index.html",import.meta.url).href;
  await page.goto(url);
  await page.locator("#loading").waitFor({state:"hidden",timeout:60000});
  run.gpu=await page.locator("#fpv").evaluate(c=>{
    const gl=c.getContext("webgl2"),ext=gl.getExtension("WEBGL_debug_renderer_info");
    return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
  });
  console.log(run.browser,run.gpu,res);
  for(const scene of (districts?["plaza","tiandi","lanes","survey","courts"]:["tower","han"]))for(const quality of (quick?[1,0]:[0,1,2])){
    await page.locator("#scene").selectOption(scene);
    await page.locator("#loading").waitFor({state:"hidden",timeout:60000});
    await page.locator("#quality").selectOption(String(quality));
    await page.locator("#play").click();
    if(fullscreen){
      await page.locator("#expand").click();
      await page.waitForFunction(()=>document.fullscreenElement!==null);
    }
    await page.waitForFunction(()=>parseFloat(document.querySelector("#speed").innerText)>3);
    const base=samples.length;
    const data=await page.evaluate(async ms=>{
      const frame=()=>new Promise(r=>requestAnimationFrame(r));
      let t=await frame(),warm=t;
      while(t-warm<1100)t=await frame();
      const read=()=>Number(document.getElementById("count").dataset.decisions);
      const physics=()=>Number(document.getElementById("clock").dataset.frame);
      const count=read(),frames=physics(),first=t,times=[];
      while(t-first<ms){
        const v=await frame();
        times.push(v-t);
        t=v;
      }
      const surface=document.getElementById("fpv");
      return {times,controlTicks:read()-count,physicsTicks:physics()-frames,seconds:(t-first)/1000,surface:[surface.width,surface.height],
        state:document.getElementById("state").innerText};
    },quick?2200:10000);
    const used=samples.slice(base);
    if(fullscreen){
      await page.locator("#expand").click();
      await page.waitForFunction(()=>document.fullscreenElement===null);
    }
    await page.locator("#details").click();
    const download=page.waitForEvent("download");
    await page.locator("#download").click();
    const info=JSON.parse(readFileSync(await (await download).path(),"utf-8"));
    await page.locator("#close").click();
    assert.equal(data.state,"导航中");
    assert.equal(info.mode,"guard");
    assert.ok(info.logs.length>10);
    const metric={scene,quality,seconds:data.seconds,surface:data.surface,fps:1000/mean(data.times),
      controlWallHz:data.controlTicks/data.seconds,decisionSimulationHz:info.decisions/info.elapsed,
      dtMs:stats(data.times),inferenceMs:stats(info.logs.slice(5).map(d=>d.inferenceMs)),
      deviceMiB:stats(used.map(s=>s[0])),gpuLoad:stats(used.map(s=>s[1])),model:info.model,
      slow25:data.times.filter(dt=>dt>25).length,slow50:data.times.filter(dt=>dt>50).length,
      physicsWallHz:data.physicsTicks/data.seconds,simulatedSeconds:info.elapsed,profile:info.profile,sceneSeed:info.sceneSeed};
    console.log([scene,quality,metric.fps.toFixed(1),metric.dtMs.p95.toFixed(2),
      metric.dtMs.p99.toFixed(2),metric.deviceMiB?.max,metric.controlWallHz.toFixed(2)].join(" "));
    run.rows.push(metric);
    assert.deepEqual(errors,[]);
    writeFileSync(join(output,name+".json"),JSON.stringify(run,null,2)+"\n");
  }
}finally{
  gpu.kill();
  await browser.close();
}
