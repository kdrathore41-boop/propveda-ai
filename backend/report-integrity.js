function latestSnapshot(snapshots=[]) {
  return [...snapshots].sort((a,b)=>new Date(b.createdAt||0)-new Date(a.createdAt||0))[0]||null;
}
function nextReportVersion(reports=[],internalPropertyId) {
  return reports.filter(x=>x.property?.id===internalPropertyId).length+1;
}
function sourceReferenceDetails(evidence=[]) {
  return evidence.filter(x=>x.sourceKey||x.source||x.reference||x.rawEvidenceRef).map(x=>({
    evidenceId:x.id,dimension:x.dimension,sourceKey:x.sourceKey||x.source||null,
    reference:x.reference||null,rawEvidenceRef:x.rawEvidenceRef||null,
    observedAt:x.observedAt||null,status:x.status||'NOT_CHECKED'
  }));
}
module.exports={latestSnapshot,nextReportVersion,sourceReferenceDetails};
