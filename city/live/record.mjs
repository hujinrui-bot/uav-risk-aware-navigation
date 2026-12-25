import {chromium} from "playwright-core";
import {createWriteStream,existsSync,mkdirSync,statSync,writeFileSync,readFileSync,unlinkSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFileSync,spawnSync} from "node:child_process";
import {gzipSync} from "node:zlib";
import {once} from "node:events";
import {resolve} from "node:path";
import {root,readSelection,report,trained,chosen,json,checksum} from "./models.mjs";
import {missions,liveMission} from "./missions.mjs";
import {tours,tour} from "./tours.mjs";
import {surveyTour,surveyed} from "./survey-tour.mjs";
import {homeTour,homeTourSpec} from "./home-tour.mjs";
import {localPolicy} from "./local-model.mjs";

const args=process.argv.slice(2);
const dev=args.includes("--dev");
const district=args.includes("--district");
const cases=district?{...tours,survey:surveyed,[homeTourSpec.id]:homeTourSpec}:missions;
const quality=Number(args.find(x=>x.startsWith("--quality="))?.split("=")[1]||2);
if(![1,2].includes(quality))throw Error("Select 1 (balanced) or 2 (fine) for 1080p");
const job=args.find(x=>!x.startsWith("--"))||"sample";
const jobs=job==="all"?Object.keys(cases):job==="sample"?(district?["housing","woodland","waterfront"]:["tower","han"]):[job];
const sample=job==="sample"?4:null;
if(!jobs.every(x=>Object.hasOwn(cases,x)))throw Error("Unknown mission");
if(district&&dev)throw Error("District videos require a frozen local policy");
if(dev&&!sample)throw Error("Select release weights before recording continuous trials");
const dir=resolve(root,"runs/live-films",sample?"sample":district?"district":"full");
const local=resolve(root,"runs/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe");
const ffmpeg=process.env.FFMPEG||(existsSync(local)?local:"ffmpeg");
const fps=60,bitrate=18_000_000;
const plan=dev?null:readSelection();
const actor=district?localPolicy():dev?trained("base","ppo",117).actor:chosen(plan,"ppo",plan.default.seed);
const options=["--ignore-gpu-blocklist","--enable-gpu","--use-angle=d3d11","--force-high-performance-gpu",
  "--disable-gpu-vsync","--disable-frame-rate-limit","--disable-background-timer-throttling"];
mkdirSync(dir,{recursive:true});
const proofs=resolve(report,"films");
mkdirSync(proofs,{recursive:true});
execFileSync(process.execPath,[resolve(root,"city/build.mjs"),"--video",...(district?["--district"]:[]),...(dev?["--dev"]:[])],{stdio:"inherit"});
const digest=checksum(resolve(root,"runs/capture.js"));

function verifyFilm(path,expected){
  const proc=spawnSync(ffmpeg,["-hide_banner","-nostdin","-xerror","-i",path,"-an","-f","null","-"],
    {maxBuffer:16e6,encoding:"utf8",windowsHide:true});
  const output=proc.stderr;
  const frames=Number(Array.from(output.matchAll(/frame=\s*(\d+)/g)).at(-1)?.[1]);
  const info=output.split(/\r?\n/).find(line=>line.includes("Video:"));
  const duration=output.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  const sec=duration?Number(duration[1])*3600+Number(duration[2])*60+Number(duration[3]):NaN;
  if(proc.status!==0||frames!==expected||!info?.includes("1920x1080")||!info.includes("60 fps")||
     !Number.isFinite(sec)||Math.abs(sec-frames/fps)>.011)throw Error(output.slice(-1800));
  return {frames,seconds:sec,info:info.trim(),fullDecode:true};
}
function compareTrace(job,events){
  const ref=job==="survey"?surveyTour(actor,sample):job==="homes"?homeTour(actor,sample):
    district?tour(job,actor,sample):liveMission(job,actor,sample);
  while(ref.tick()){}
  const expected=ref.run.logs;
  if(events.length!==expected.length)throw Error("Decision count mismatch");
  let error=0;
  for(let j=0;j<expected.length;j++){
    for(const k of ["goal","mode","reason","t"])if(events[j][k]!==expected[j][k])throw Error("Mismatch "+[k,j]);
    for(const k of ["obs","action","raw","cmd","x","v","goalPosition"])
      for(let i=0;i<expected[j][k].length;i++)error=Math.max(error,Math.abs(expected[j][k][i]-events[j][k][i]));
  }
  if(!(error<.0001))throw Error("Divergent trajectory: "+error);
  return {decisions:expected.length,maxAbsoluteError:error};
}
for(const key of jobs){
  const out=resolve(dir,key+".mp4"),source=resolve(dir,key+".h264");
  const index=resolve(dir,key+".json");
  if(!sample&&existsSync(out)&&!args.includes("--replace")){
    if(!existsSync(index))throw Error("Existing film without proof; examine it and pass --replace if appropriate");
    const record=JSON.parse(readFileSync(index));
    if(record.bundle!==digest||record.quality!==quality)throw Error("Existing film uses a different build / quality: "+key);
    console.log(key,"already recorded");continue;
  }
  const start=Date.now();
  const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",args:options});
  const stream=createWriteStream(source),logs=[],errors=[];
  let capture;
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",e=>{console.log(key,e.text().slice(0,550));if(e.type()==="error")errors.push(e.text())});
    await page.exposeFunction("deliver",async data=>{
      if(!stream.write(Buffer.from(data,"base64")))await once(stream,"drain");
    });
    await page.exposeFunction("deliverTrace",data=>{logs.push(...JSON.parse(data))});
    await page.goto(new URL("./export.html",import.meta.url).href);
    await page.waitForSelector("body[data-ready],body[data-failed]",{timeout:60000});
    if(errors.length)throw Error(errors.join("; "));
    capture=await page.evaluate(p=>window.capture(p),{job:key,seconds:sample,bitrate,quality});
    if(errors.length)throw Error(errors.join("; "));
  }finally{
    stream.end();await once(stream,"finish");
    await browser.close();
  }
  const wallSeconds=(Date.now()-start)*.001;
  const {evidence,config}=capture;
  const tick=1200000/fps;
  execFileSync(ffmpeg,["-hide_banner","-v","error","-y","-r",String(fps),"-i",source,
    "-c:v","copy","-bsf:v","setts=pts=N*"+tick+":dts=N*"+tick+":duration="+tick+":time_base=1/1200000",
    "-video_track_timescale","1200000","-movflags","+faststart","-metadata","title=FPV / "+key+" / PPO simulation",
    "-metadata","comment=Simulated, not a real flight. OSM contributors, OpenFreeMap, OpenMapTiles, Poly Haven.",out],
    {stdio:"inherit"});
  const trace=resolve(dir,key+".json.gz");
  writeFileSync(trace,gzipSync(JSON.stringify({...evidence,logs})));
  const decode=verifyFilm(out,evidence.frames);
  const parity=compareTrace(key,logs);
  const {history,targets,events,...row}=evidence;
  const hash=createHash("sha256");
  // Streaming avoids reading a multi-gigabyte film into a single buffer.
  const {createReadStream}=await import("node:fs");
  for await(const part of createReadStream(out))hash.update(part);
  const record={...row,quality,config,wallSeconds,bytes:statSync(out).size,decode,parity,
    bundle:digest,videoSha256:hash.digest("hex"),traceSha256:checksum(trace)};
  json(index,record);
  if(!sample)json(resolve(proofs,key+".json"),record);
  console.log(key,record.status,record.completed,decode,parity,wallSeconds.toFixed(1)+" s render");
  unlinkSync(source);
}
