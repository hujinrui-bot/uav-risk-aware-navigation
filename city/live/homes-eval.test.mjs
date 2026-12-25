import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {dir,report,checksum} from "./models.mjs";
import cfg from "./homes-protocol.json" with {type:"json"};

test("independent residential evaluation, report and manifest agree",()=>{
  const output=resolve(report,"homes"),manifest=JSON.parse(readFileSync(resolve(output,"manifest.json"))),
    results=JSON.parse(readFileSync(resolve(output,"results.json"))),
    csv=readFileSync(resolve(output,"episodes.csv"),"utf8");
  assert.deepEqual(manifest.maps,cfg.maps);
  assert.deepEqual(manifest.cases,cfg.cases);
  assert.deepEqual(manifest.caps,cfg.caps);
  for(const [path,digest] of Object.entries(manifest.sources))assert.equal(checksum(resolve(dir,path)),digest,path);
  assert.equal(manifest.outputs.results,checksum(resolve(output,"results.json")));
  assert.equal(manifest.outputs.episodes,checksum(resolve(output,"episodes.csv")));
  assert.equal(results.n,cfg.maps.length*cfg.cases.length*cfg.caps.length*10);
  assert.equal(csv.trimEnd().split(/\r?\n/).length,results.n+1);
  assert.deepEqual(Object.fromEntries(Object.entries(results.methods).map(([name,r])=>
    [name,[r.n,r.arrived,r.collision,r.timeout]])),{
      geo:[144,144,0,0],ppo:[432,0,432,0],
      "local-guided":[432,423,9,0],"local-guard":[432,432,0,0]});
  assert.equal(results.pairedDifferences["local-guard"].differenceVsGeo,0);
  assert.ok(results.methods["local-guard"].editRate>0.16);
});
