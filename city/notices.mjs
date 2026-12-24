import {readFileSync,writeFileSync} from "node:fs";

const here=new URL("./",import.meta.url);
const content=["# Third-party notices / 第三方声明\n",
  "Components of the offline site and the mesh preparation tool. See [geographic and CC0 asset credits](REFERENCES.md) for data and image terms.\n"];
for(const pkg of ["three","@dgreenheck/ez-tree","ngraph.path","lucide-static","meshoptimizer"]){
  const base=new URL("node_modules/"+pkg+"/",here);
  const m=JSON.parse(readFileSync(new URL("package.json",base)));
  const file=pkg==="meshoptimizer"?"LICENSE.md":"LICENSE";
  const license=readFileSync(new URL(file,base),"utf8").replace(/\r/g,"").replace(/[ \t]+$/gm,"").trim();
  content.push("## "+pkg+" "+m.version+"\n","\x60\x60\x60text\n"+license+"\n\x60\x60\x60\n");
}
writeFileSync(new URL("THIRD_PARTY_NOTICES.md",here),content.join("\n"));
