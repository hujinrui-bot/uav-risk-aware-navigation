import {build} from "esbuild";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {cfg,weights,readSelection,checksum} from "./live/models.mjs";
import {localNetwork,localSelection} from "./live/local-model.mjs";
import {packs} from "./packs.mjs";

const video=process.argv.includes("--video");
const source=video?"city/live/capture.mjs":"city/app.mjs";
const output=video?"runs/capture.js":"docs/city/flight.js";
const root=fileURLToPath(new URL("../",import.meta.url));
const dev=process.argv.includes("--dev");
const plan=dev&&video?null:readSelection();
if(!dev&&plan.version!==cfg.version)throw Error("Wrong release model version");

const delivery=packs(root);
const built=await build({
  absWorkingDir:root,entryPoints:[source],outfile:output,
  target:["es2022"],format:"iife",bundle:true,minify:true,charset:"utf8",legalComments:"eof",
  loader:{".jpg":"dataurl",".png":"dataurl",".webp":"dataurl",".svg":"text"},
  write:video,
  plugins:[...(video?[]:[delivery.plugin]),{
    name:"flight-actors",
    setup(builder){
      builder.onResolve({filter:/^selected:all$/},()=>({path:"release",namespace:"weights"}));
      builder.onResolve({filter:/^selected:trials$/},()=>({path:"trials",namespace:"tests"}));
      builder.onLoad({filter:/.*/,namespace:"tests"},()=>{
        if(dev)return {contents:"null",loader:"json"};
        const folder=resolve(root,"reports/fpv");
        const files=["district","local"].map(key=>JSON.parse(readFileSync(resolve(folder,key,"index.json"))));
        return {contents:"export default {get base(){return "+delivery.emit("district-trials",files[0],"study")+
          "},get local(){return "+delivery.emit("local-trials",files[1],"study")+"}}",loader:"js"};
      });
      builder.onLoad({filter:/.*/,namespace:"weights"},()=>{
        const entries=plan.selected.map(entry=>{
          const path=resolve(weights,entry.subdir,"actor.json");
          if(entry.actorSha256!==checksum(path))throw Error("Release weights changed");
          return JSON.parse(readFileSync(path));
        });
        const specialized=dev?[]:cfg.seeds.map(seed=>localNetwork(seed));
        const localSeed=dev?null:localSelection().defaultSeed;
        return delivery.modelSet({defaultSeed:plan.default.seed,entries,specialized,localSeed});
      });
      builder.onResolve({filter:/^selected:local$/},()=>({path:"local",namespace:"local"}));
      builder.onLoad({filter:/.*/,namespace:"local"},()=>{
        if(dev||!process.argv.includes("--district"))return {contents:"null",loader:"json"};
        return {contents:JSON.stringify(localNetwork()),loader:"json"};
      });
      builder.onResolve({filter:/^selected:(default|blind)$/},args=>{
        const key=args.path.split(":")[1],entry=plan?.[key];
        const path=resolve(weights,entry?.subdir||((key==="default"?"ppo":"blind")+"-117"),"actor.json");
        if(!dev&&entry.actorSha256!==checksum(path))throw Error("Release weights changed");
        return {path};
      });
    }
  }],
  logLevel:"info"
});
if(!video)await delivery.finish(built.outputFiles[0].contents);
