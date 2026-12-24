// Count consecutive decision runs, not hypothetical collisions avoided.
export function interventions(logs) {
  let clearance=0,progress=0,contactForecast=0,filtered=0,start=-1;
  const segments=[];
  for(const [i,d] of logs.entries()){
    if(Number.isFinite(d.rawFree))filtered++;
    if(!d.reason){start=-1;continue}
    if(d.reason==="clearance")clearance++;
    else if(d.reason==="progress")progress++;
    if(Number.isFinite(d.rawFree)&&d.rawFree<=0)contactForecast++;
    if(start<0){
      start=i;
      segments.push({start,end:i});
    }else segments.at(-1).end=i;
  }
  const edits=segments.reduce((n,s)=>n+s.end-s.start+1,0);
  const longest=segments.reduce((n,s)=>Math.max(n,s.end-s.start+1),0);
  return {decisions:logs.length,edits,retained:logs.length-edits,segments,clearance,
    progress,contactForecast,filtered,longest};
}
