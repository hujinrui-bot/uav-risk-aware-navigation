// Delivery copies: same simulation, timeline, order and frame count. Keep the
// original local 1080p streams and their browser traces out of Git.
import {createReadStream,existsSync,mkdirSync,readFileSync,statSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {root,report,json,checksum} from "./models.mjs";
import {tours} from "./tours.mjs";

const dir=resolve(root,"docs/videos");
const films=resolve(root,"runs/live-films/district");
const archive=resolve(report,"films");
const tool=resolve(root,"runs/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe");
const ffmpeg=process.env.FFMPEG||(existsSync(tool)?tool:"ffmpeg");
const args=process.argv.slice(2),verify=args.includes("--verify");
const normal=["-hide_banner","-nostdin","-y","-loglevel","error"];
const read=path=>JSON.parse(readFileSync(path));
const names=["housing","survey",...Object.keys(tours).filter(id=>id!=="housing"),"homes"];
const keys=args.filter(a=>!a.startsWith("--"));
assert.ok(keys.every(id=>names.includes(id)));
async function hash(file){
  const h=createHash("sha256");
  for await(const chunk of createReadStream(file))h.update(chunk);
  return h.digest("hex");
}
function inspect(file,frames,width,height){
  const proc=spawnSync(ffmpeg,["-hide_banner","-nostdin","-xerror","-i",file,"-an","-f","null","-"],
    {encoding:"utf8",maxBuffer:16000000,windowsHide:true});
  const stderr=proc.stderr;
  assert.equal(proc.status,0,stderr?.slice(-400));
  const line=stderr.split(/\r?\n/).find(s=>s.includes("Video:"));
  assert.ok(line.includes(width+"x"+height)&&line.includes("60 fps")&&line.includes("h264"),line);
  assert.equal(Number([...stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)[1]),frames);
  const t=stderr.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  assert.ok(Math.abs(frames/60-Number(t[1])*3600-Number(t[2])*60-Number(t[3]))<.011);
  return line.trim();
}
function timeline(row){
  const file=resolve(report,"tours",row.job+"-"+row.model.seed+".json.gz");
  const original=JSON.parse(gunzipSync(readFileSync(file)));
  assert.equal(original.frames,row.frames);
  assert.equal(original.logs.length,row.decisions);
  assert.equal(original.interventions,row.interventions);
  const points=original.logs.map(d=>[Math.round(d.clearance*1000),Math.round(Math.hypot(...d.v)*100),
    d.reason==="clearance"?1:d.reason==="progress"?2:0,d.goal]);
  return {scene:row.scene,area:row.area,seed:row.model.seed,version:row.model.version,dist:row.metres,min:row.minFree,
    changed:row.changed,arrivals:row.arrivals,collisions:row.collisions,portals:row.portals,gates:row.gateChanges,
    bursts:row.audit.bursts,interventions:row.interventions,frames:row.frames,seconds:row.elapsed,points,
    events:original.events.filter(e=>e.closed!==undefined||e.err!==undefined).map(e=>[e.time,e.label])};
}
mkdirSync(dir,{recursive:true});
const items={};
for(const id of keys.length?keys:names){
  const src=resolve(films,id+".mp4"),dst=resolve(dir,id+".mp4");
  const info=resolve(archive,id+"-web.json"),poster=resolve(dir,id+".jpg");
  const row=read(resolve(archive,id+".json"));
  assert.equal(row.job,id);
  assert.ok(row.decode.fullDecode&&row.parity.maxAbsoluteError<.0001);
  const long=row.elapsed>120;
  const width=long?960:1280,height=long?540:720,rate=long?1160:3060;
  if(!verify&&(!existsSync(dst)||args.includes("--replace"))){
    assert.equal(await hash(src),row.videoSha256);
    const p=["-i",src,"-vf","scale="+width+":"+height+":in_range=full:out_range=tv:flags=lanczos,format=yuv420p",
      "-fps_mode","passthrough","-threads","5","-c:v","libx264","-preset","medium","-b:v",rate+"k","-maxrate",
      Math.round(rate*1.36)+"k","-bufsize",rate*2+"k","-g","120","-color_range","tv",
      "-colorspace","bt709","-color_primaries","bt709","-color_trc","iec61966-2-1","-movflags","+faststart","-an",dst];
    execFileSync(ffmpeg,[...normal,...p],{stdio:"inherit",windowsHide:true});
    const pick={housing:15.6,dense:24.2,homes:18.4,survey:6.7,woodland:2.3,waterfront:1.55,
      roundabout:6.2,diversion:4.38,long:31.5}[id];
    execFileSync(ffmpeg,[...normal,"-ss",String(Math.min(pick,row.elapsed*.88)),"-i",src,
      "-vf","scale=1176:-2:flags=lanczos","-frames:v","1","-q:v","2",poster],{stdio:"inherit",windowsHide:true});
    const stream=inspect(dst,row.frames,width,height);
    json(info,{job:id,width,height,fps:60,frames:row.frames,seconds:row.elapsed,source:row.videoSha256,
      sha256:await hash(dst),poster:checksum(poster),bytes:statSync(dst).size,stream,fullDecode:true});
  }
  const meta=read(info);
  assert.equal(meta.sha256,await hash(dst));
  assert.equal(meta.source,row.videoSha256);
  assert.equal(meta.poster,checksum(poster));
  const thumb=resolve(dir,id+".webp");
  if(!verify&&(!existsSync(thumb)||args.includes("--replace"))){
    execFileSync(ffmpeg,[...normal,"-i",poster,"-vf","scale=256:144:flags=lanczos",
      "-frames:v","1","-c:v","libwebp","-quality","76",thumb],{stdio:"inherit",windowsHide:true});
  }
  assert.ok(statSync(thumb).size<32000);
  assert.equal(readFileSync(thumb).subarray(8,12).toString(),"WEBP");
  assert.ok(meta.bytes<99*1024**2&&meta.bytes===statSync(dst).size);
  if(verify)inspect(dst,row.frames,width,height);
  items[id]={...timeline(row),height:meta.height,size:meta.bytes};
  console.log(id,meta.frames,meta.seconds,meta.bytes,meta.height+"p60");
}
if(!keys.length){
  const manifest=resolve(root,"docs/city/recordings.js");
  const data="window.flightArchive="+JSON.stringify(items)+";\n";
  if(verify)assert.equal(readFileSync(manifest,"utf8").replaceAll("\r",""),data);
  else writeFileSync(manifest,data);
}
