// Optional regeneration of the small, spatially registered initial textures.
// The release ships these derivatives, so the normal build does not need FFmpeg.
import {readdirSync,existsSync,mkdirSync,statSync} from "node:fs";
import {resolve,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

const city=fileURLToPath(new URL("./",import.meta.url));
const bundled=resolve(city,"../runs/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe");
const ffmpeg=process.env.FFMPEG||(existsSync(bundled)?bundled:"ffmpeg");
const plants=resolve(city,"node_modules/@dgreenheck/ez-tree/src/lib/assets");
const textures=resolve(city,"textures"),out=resolve(textures,"preview");
const sources=readdirSync(textures).filter(x=>/\.(jpg|webp)$/.test(x)).map(x=>resolve(textures,x));
for(const name of ["ash","aspen","oak","pine"])sources.push(resolve(plants,"leaves",name+"_color.png"));
for(const name of ["oak_color","oak_normal","oak_roughness","willow_color","willow_normal"]){
  sources.push(resolve(plants,"bark",name+"_1k.jpg"));
}
mkdirSync(out,{recursive:true});
let bytes=0;
for(const src of sources){
  const name=basename(src),target=resolve(out,name+".webp");
  const size=name==="sky.jpg"?768:name==="brick.jpg"||name==="asphalt.jpg"||name==="earth.jpg"?384:
    name.endsWith(".png")?160:/(?:_n\.|_nor|normal|roughness)/.test(name)?128:224;
  execFileSync(ffmpeg,["-hide_banner","-nostdin","-loglevel","error","-y","-i",src,
    "-vf","scale="+size+":-2:flags=lanczos","-frames:v","1","-c:v","libwebp","-quality","73",
    "-compression_level","5",target],{stdio:"inherit",windowsHide:true});
  bytes+=statSync(target).size;
}
console.log(sources.length,"preview textures,",bytes,"bytes");
