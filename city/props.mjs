import {MeshoptSimplifier as tool} from "meshoptimizer";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

const cache=fileURLToPath(new URL("../runs/wuhan/",import.meta.url));
const input=name=>JSON.parse(readFileSync(resolve(cache,name)));
await tool.ready;
const result={};
for(const [label,{name,limit}] of Object.entries(input("props-input.json"))){
  const src=input(name+".gltf");
  const blob=readFileSync(resolve(cache,name+".bin"));
  function array(i,n){
    const a=src.accessors[i],v=src.bufferViews[a.bufferView];
    const Typed={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
    if(!Typed||v.buffer!==0||v.byteStride)throw Error("Unexpected attribute");
    return new Typed(blob.buffer,blob.byteOffset+(v.byteOffset??0)+(a.byteOffset??0),a.count*n);
  }
  const variants=[];
  for(const m of src.meshes)for(const p of m.primitives){
    const xyz=array(p.attributes.POSITION,3),tex=array(p.attributes.TEXCOORD_0,2);
    const source=Uint32Array.from(array(p.indices,1));
    const [triangles]=tool.simplifyWithAttributes(source,xyz,3,tex,2,[.41,.41],null,
      Math.min(source.length,limit*3),.27,["Permissive"]);
    const [indices,n]=tool.compactMesh(triangles);
    const bounds=[0,1,2].map(k=>{
      let lo=Infinity,hi=-Infinity;
      for(let i=k;i<xyz.length;i+=3){lo=Math.min(lo,xyz[i]);hi=Math.max(hi,xyz[i])}
      return [lo,hi];
    });
    const dims=bounds.map(([lo,hi])=>hi-lo);
    console.log(label,m.name,source.length/3,triangles.length/3,n,dims.map(x=>x.toFixed(2)));
    if(Math.min(...dims)<.0001)continue;
    const pos=Array(3*n),uv=Array(2*n);
    for(let i=0;i<indices.length;i++){
      const j=indices[i];
      if(j>=n)continue;
      for(let k=0;k<3;k++)pos[3*j+k]=+((xyz[i*3+k]-bounds[k][0])/dims[k]-.5).toFixed(5);
      for(let k=0;k<2;k++)uv[2*j+k]=+tex[i*2+k].toFixed(5);
    }
    if(pos.includes(undefined)||uv.includes(undefined))throw Error("Unreferenced mesh vertex");
    variants.push({pos,uv,idx:Array.from(triangles),dims});
  }
  result[label]=variants.slice(0,label==="rocks"?5:1);
}
writeFileSync(new URL("./textures/props.json",import.meta.url),JSON.stringify(result)+"\n");
