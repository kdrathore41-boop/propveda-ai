function evidenceFreshness(e, now=Date.now()) {
  const observedAt=e?.observedAt;
  const d=new Date(observedAt);
  if(!observedAt||Number.isNaN(d.getTime())) return {label:'UNKNOWN',ageDays:null};
  const delta=now-d.getTime();
  if(delta<0) return {label:'FUTURE_DATED',ageDays:Math.ceil(Math.abs(delta)/86400000)};
  const age=Math.floor(delta/86400000);
  return {label:age<=30?'FRESH':age<=180?'AGING':'STALE',ageDays:age};
}
function blocksDecisionFreshness(e, now=Date.now()) {
  return ['STALE','FUTURE_DATED'].includes(evidenceFreshness(e,now).label);
}
module.exports={evidenceFreshness,blocksDecisionFreshness};
