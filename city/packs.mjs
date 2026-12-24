// Classic scripts work offline from file: as well as over HTTPS. Keep only
// non-executable scene data and network parameters in the independent packs.
import {createHash} from "node:crypto";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve,relative,basename} from "node:path";
import {build} from "esbuild";

export function packs(root){
  const files=new Map();
  const folder=resolve(root,"docs/city/packs");
  const emit=(key,value,group='core')=>{
    const item=JSON.stringify(value);
    if(files.has(key)&&files.get(key).item!==item)throw Error("Conflicting packs: "+key);
    files.set(key,{item,group});
    return 'globalThis.flightParts['+JSON.stringify(key)+']';
  };
  const assetFile=path=>relative(root,path).split("\\").join("/");
  function asset(path,value){
    const study=basename(path)==="index.json";
    const content=emit(assetFile(path),value,study?"study":"core");
    if(study)return {contents:"export default ()=>"+content,loader:"js"};
    return {contents:"export default "+content,loader:"js"};
  }
  const plugin={name:"browser-parts",setup(builder){
    builder.onLoad({filter:/\.(?:webp|jpg|png)$/},({path})=>{
      const extension=path.split(".").at(-1);
      const mime=extension==="jpg"?"jpeg":extension;
      const key=assetFile(path);
      emit("full:"+key,"data:image/"+mime+";base64,"+readFileSync(path,"base64"),"full");
      const preview=resolve(root,"city/textures/preview",basename(path)+".webp");
      emit("preview:"+key,"data:image/webp;base64,"+readFileSync(preview,"base64"),"preview");
      return {contents:"export default {source:"+JSON.stringify(key)+"}",loader:"js"};
    });
    builder.onLoad({filter:/(?:wuhan|props|index|vegetation)\.json$/},({path})=>
      asset(path,JSON.parse(readFileSync(path))));
  }};
  function actors(values,seed){
    const arrays=[];
    for(const net of values){
      const {layers,...meta}=net;
      const weights=layers.map(({w,b})=>{
        const bytes=Buffer.alloc(4*(b.length+w.length*w[0].length));
        let j=0;
        for(const num of [...w.flat(),...b]){bytes.writeFloatLE(num,j);j+=4}
        return {width:w[0].length,height:b.length,bytes:bytes.toString("base64")};
      });
      arrays.push(emit("net-"+net.seed+"-"+net.steps+"-"+(net.noHistory?"blind":layers[0].w[0].length),{...meta,layers:weights},net.seed===seed?"core":"study"));
    }
    return "["+arrays.join(",")+"].filter(Boolean).map(decodeNet)";
  }
  function modelSet({defaultSeed,entries,specialized,localSeed,previews=[],aheadSeed=null}){
    return {contents:`
      function decodeNet(net){
        const layers=net.layers.map(({width,height,bytes})=>{
          const binary=atob(bytes);
          const values=Uint8Array.from(binary,s=>s.charCodeAt(0));
          if(values.length!==height*(width+1)*4)throw Error("策略文件不完整");
          const view=new DataView(values.buffer);
          let j=0;
          const next=()=>view.getFloat32((j++)*4,true);
          return {w:Array.from({length:height},()=>Array.from({length:width},next)),b:Array.from({length:height},next)};
        });
        return {...net,layers};
      }
      export default {defaultSeed:${defaultSeed},get entries(){return ${actors(entries,defaultSeed)}},
        get specialized(){return ${actors(specialized,localSeed)}},localSeed:${localSeed},
        get previews(){return ${actors(previews,aheadSeed)}},aheadSeed:${aheadSeed}};
    `,loader:"js"};
  }
  async function finish(program){
    mkdirSync(folder,{recursive:true});
    const list=[];
    const part=(name,data,group)=>{
      const path=resolve(folder,name+".js");
      writeFileSync(path,data);
      const digest=createHash("sha256").update(data);
      const key=digest.copy().digest("hex").slice(0,15);
      const size=Buffer.byteLength(data);
      list.push({group,path:"city/packs/"+basename(path)+"?v="+key,integrity:"sha256-"+digest.digest("base64"),size});
    };
    let id=0;
    for(const group of ["core","preview","study","full"]){
      let block=[];
      const flush=()=>{
        if(!block.length)return;
        part("data-"+id++,"globalThis.registerFlightData({"+block.join(",")+"});\n",group);
        block=[];
      };
      for(const [key,meta] of [...files].sort(([a],[b])=>a<b?-1:1)){
        if(meta.group!==group)continue;
        const line=JSON.stringify(key)+":"+meta.item;
        const size=Buffer.byteLength(block.join(","))+Buffer.byteLength(line);
        if(size>(group==="core"?410000:615000))flush();
        block.push(line);
      }
      flush();
    }
    part("program",program,"program");
    await build({absWorkingDir:root,entryPoints:["city/boot.mjs"],outfile:"docs/city/flight.js",
      format:"iife",minify:true,bundle:true,target:"es2022",charset:"utf8",define:{FLIGHT_PARTS:JSON.stringify(list)}});
    console.log("Delivery: "+list.length+" scripts, "+list.reduce((a,r)=>a+r.size,0)+" bytes");
  }
  return {emit,plugin,modelSet,finish};
}
