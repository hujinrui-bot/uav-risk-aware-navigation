// Prepare a reproducible work area; never write into the published models.
import {cpSync,existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve,dirname,relative} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
const root=fileURLToPath(new URL("../../",import.meta.url));
const args=process.argv.slice(2),name=args[0];
if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(name||"")||args.slice(1).some(a=>a!=="--weights")){
  throw Error("node city/live/workspace.mjs <new-name> [--weights]");
}
const out=resolve(root,"runs/reproduction",name);
if(existsSync(out))throw Error("Use another name; an existing experiment must not be overwritten.");
mkdirSync(out,{recursive:true});
const files=[];
function copy(path){
  const a=resolve(root,path),b=resolve(out,path);
  mkdirSync(dirname(b),{recursive:true});
  cpSync(a,b,{recursive:true,force:false,errorOnExist:true,
    filter:p=>!p.endsWith("node_modules")&&!p.endsWith("__pycache__")});
}
for(const p of ["city","docs/city/lanes.json","docs/city/wuhan.json","docs/city/sources.json",
  "requirements.txt","requirements-risknav.txt","requirements-risknav-lock.txt"])copy(p);
if(args.includes("--weights")){
  copy("models/live");
  for(const path of ["local/selection.json","local/models.json","ahead/selection.json",
    "test/index.json","additional/index.json","district/index.json","local/index.json","ahead/index.json"]){
    const file="reports/fpv/"+path;
    if(existsSync(resolve(root,file)))copy(file);
  }
}
function walk(folder){
  for(const item of readdirSync(folder,{withFileTypes:true})){
    const path=resolve(folder,item.name);
    if(item.isDirectory())walk(path);
    else if(item.isFile())files.push([relative(out,path).split("\\").join("/"),
      createHash("sha256").update(readFileSync(path)).digest("hex")]);
  }
}
walk(out);
writeFileSync(resolve(out,"snapshot.json"),JSON.stringify({node:process.version,weights:args.includes("--weights"),
  files:Object.fromEntries(files)},null,2)+"\n");
console.log("Working copy:",out,"|",files.length,"inputs");
console.log("Next: npm ci --prefix city --no-fund --no-audit (run from this copy)");
