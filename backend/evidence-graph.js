function buildEvidenceGraph({property,evidence,assessment,propertyIntelligence}) {
  const nodes=[];
  const edges=[];
  const seen=new Set();
  const assessmentDimensions=(assessment&&assessment.dimensions)||{};

  const addNode=(id,type,label,meta={})=>{
    if(!seen.has(id)){
      seen.add(id);
      nodes.push({id,type,label,meta});
    }
  };

  const hasKhasra=Boolean(String(property.khasra||'').trim());
  addNode(`property:${property.id}`,'PROPERTY',property.name||property.propertyId,{
    propertyId:property.propertyId,
    location:property.location||'',
    recordType:property.recordType||null,
    sourceKey:property.sourceKey||null,
    sourceRecordId:property.sourceRecordId||null,
    identityStatus:hasKhasra?'KHASRA_RECORDED_NOT_INDEPENDENTLY_VERIFIED':'KHASRA_NOT_ESTABLISHED'
  });

  if(hasKhasra){
    const khasraId=`khasra:${String(property.khasra).trim()}`;
    addNode(khasraId,'KHASRA',String(property.khasra).trim(),{status:'RECORDED_NOT_INDEPENDENTLY_VERIFIED'});
    edges.push({from:`property:${property.id}`,to:khasraId,type:'IDENTITY_REFERENCE'});
  }

  // ABPAS plot numbers are planning-table references, not revenue Khasra numbers.
  // Keep them as a separate node and never promote them to land-record identity.
  const abpas=property.abpasRecord&&typeof property.abpasRecord==='object'?property.abpasRecord:{};
  const plotNo=String(property.plotNo||property.plotNumber||abpas.plotno||'').trim();
  if(plotNo){
    const sourceKey=String(property.sourceKey||'UNKNOWN');
    const sourceRecordId=String(property.sourceRecordId||abpas.objectid||'');
    const plotRefId=`plot-reference:${sourceKey}:${sourceRecordId||plotNo}`;
    addNode(plotRefId,'PLOT_REFERENCE',`Plot ${plotNo}`,{
      plotNo,
      colony:property.project||abpas.colony||null,
      wardNo:abpas.wardno==null?null:String(abpas.wardno),
      sourceKey,
      sourceRecordId:sourceRecordId||null,
      identityScope:'PLANNING_RECORD_ONLY',
      khasraEquivalent:false
    });
    edges.push({from:`property:${property.id}`,to:plotRefId,type:'HAS_PLANNING_REFERENCE'});
    if(sourceRecordId){
      const recordId=`source-record:${sourceKey}:${sourceRecordId}`;
      addNode(recordId,'SOURCE_RECORD',`${sourceKey} record ${sourceRecordId}`,{
        sourceKey,sourceRecordId,recordType:property.recordType||'PUBLIC_RECORD_REFERENCE'
      });
      edges.push({from:plotRefId,to:recordId,type:'RECORDED_IN'});
    }
  } else if(property.sourceRecordId){
    const sourceKey=String(property.sourceKey||'UNKNOWN');
    const recordId=`source-record:${sourceKey}:${String(property.sourceRecordId)}`;
    addNode(recordId,'SOURCE_RECORD',`${sourceKey} record ${String(property.sourceRecordId)}`,{
      sourceKey,sourceRecordId:String(property.sourceRecordId),recordType:property.recordType||null
    });
    edges.push({from:`property:${property.id}`,to:recordId,type:'HAS_SOURCE_RECORD'});
  }

  (evidence||[]).forEach(e=>{
    const dimension=String(e.dimension||'UNKNOWN').toUpperCase();
    const dimensionAssessment=assessmentDimensions[dimension];
    const dimensionStatus=dimensionAssessment?.status||e.status||'NOT_CHECKED';
    const dimensionConfidence=dimensionAssessment?.confidence||e.confidence||'UNKNOWN';
    const eid=`evidence:${e.id}`;
    const sid=`source:${e.sourceKey||e.source||'UNKNOWN'}`;
    const did=`dimension:${dimension}`;

    addNode(did,'DIMENSION',dimension,{
      status:dimensionStatus,
      confidence:dimensionConfidence,
      evidenceCount:dimensionAssessment?.evidenceCount||0
    });
    addNode(sid,'SOURCE',e.sourceKey||e.source||'UNKNOWN');
    addNode(eid,'EVIDENCE',e.observation||'Observation',{
      status:e.status||'NOT_CHECKED',
      confidence:e.confidence||'UNKNOWN',
      observedAt:e.observedAt||null,
      reference:e.reference||'',
      verificationMethod:e.verificationMethod||null
    });
    edges.push({from:`property:${property.id}`,to:did,type:'HAS_DIMENSION'});
    edges.push({from:did,to:eid,type:'OBSERVED_BY'});
    edges.push({from:eid,to:sid,type:'ATTRIBUTED_TO'});
  });

  const open=Object.entries(assessmentDimensions).filter(([,v])=>['UNRESOLVED','CONFLICTING','NOT_CHECKED'].includes(v.status));
  addNode('decision:current','DECISION',assessment?.decision||'NOT_CHECKED',{openDimensions:open.length});
  edges.push({from:`property:${property.id}`,to:'decision:current',type:'DECISION_STATE'});

  const rawCoverage=propertyIntelligence?.evidenceCoverage;
  const coveragePercent=typeof rawCoverage==='number'?rawCoverage:
    typeof rawCoverage?.percentage==='number'?rawCoverage.percentage:
    typeof rawCoverage?.coveragePercent==='number'?rawCoverage.coveragePercent:
    typeof rawCoverage?.dimensionsCovered==='number'&&typeof rawCoverage?.totalDimensions==='number'&&rawCoverage.totalDimensions>0?
      Math.round((rawCoverage.dimensionsCovered/rawCoverage.totalDimensions)*100):0;

  return {
    generatedAt:new Date().toISOString(),
    propertyId:property.id,
    propertyReference:property.propertyId||null,
    nodes,edges,
    summary:{
      nodeCount:nodes.length,edgeCount:edges.length,evidenceCount:(evidence||[]).length,
      openDimensions:open.length,coverage:coveragePercent,
      khasraIdentityEstablished:hasKhasra,
      planningPlotReferencePresent:Boolean(plotNo)
    },
    principles:[
      'Every evidence node remains attributed to its source.',
      'An ABPAS plot number is a planning reference and is not a revenue Khasra number.',
      'Graph relationships are derived from stored records; they do not prove ownership or legal title.',
      'NO EVIDENCE ≠ NEGATIVE EVIDENCE.'
    ]
  };
}

module.exports={buildEvidenceGraph};
