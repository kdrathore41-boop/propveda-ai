'use strict';
const assert=require('assert');
const {buildEvidenceGraph}=require('./evidence-graph');

const property={
  id:'prop_abpas_test',propertyId:'NX-ABPAS-151575',name:'Test Colony · Plot 142/17',
  location:'Katangi, Jabalpur, Madhya Pradesh',district:'Jabalpur',tehsil:'Katangi',
  khasra:'',recordType:'PUBLIC_RECORD_REFERENCE',sourceKey:'MP_ABPAS_ARCGIS',
  sourceRecordId:'151575',project:'Test Colony',
  abpasRecord:{objectid:151575,plotno:'142/17',colony:'Test Colony',wardno:4,plotarea_sqft:1000}
};
const evidence=[{
  id:'ev_abpas_test',propertyId:property.id,dimension:'PLANNING',
  observation:'ABPAS public planning-table observation',sourceKey:'MP_ABPAS_ARCGIS',
  source:'Madhya Pradesh ABPAS public planning table',reference:'https://example.gov/record/151575',
  observedAt:'2026-12-26T00:00:00.000Z',status:'NOT_CHECKED',confidence:'MEDIUM',
  verificationMethod:'READ_ONLY_PUBLIC_ARCGIS_QUERY'
}];
const graph=buildEvidenceGraph({property,evidence,assessment:{decision:'NOT_CHECKED',dimensions:{PLANNING:{status:'NOT_CHECKED',confidence:'MEDIUM',evidenceCount:1}}},propertyIntelligence:{evidenceCoverage:{dimensionsCovered:1,totalDimensions:8}}});
const nodeIds=new Set(graph.nodes.map(n=>n.id));
assert(graph.nodes.some(n=>n.type==='PLOT_REFERENCE'&&n.label==='Plot 142/17'));
assert(graph.nodes.some(n=>n.type==='SOURCE_RECORD'&&n.meta.sourceRecordId==='151575'));
assert(!graph.nodes.some(n=>n.type==='KHASRA'));
assert.strictEqual(graph.summary.khasraIdentityEstablished,false);
assert.strictEqual(graph.summary.planningPlotReferencePresent,true);
assert(graph.principles.some(x=>x.includes('not a revenue Khasra')));
assert(graph.edges.some(e=>e.type==='HAS_PLANNING_REFERENCE'));
assert(graph.edges.some(e=>e.type==='RECORDED_IN'));
assert(graph.nodes.some(n=>n.type==='EVIDENCE'&&n.meta.status==='NOT_CHECKED'));
for(const edge of graph.edges){
  assert(nodeIds.has(edge.from),'Missing source node '+edge.from);
  assert(nodeIds.has(edge.to),'Missing target node '+edge.to);
}
const khasraProperty={...property,id:'prop_khasra_test',khasra:'88/2',abpasRecord:null};
const khasraGraph=buildEvidenceGraph({property:khasraProperty,evidence:[],assessment:{decision:'NOT_CHECKED'},propertyIntelligence:{}});
assert(khasraGraph.nodes.some(n=>n.type==='KHASRA'&&n.label==='88/2'));
assert.strictEqual(khasraGraph.summary.khasraIdentityEstablished,true);
assert.strictEqual(khasraGraph.summary.planningPlotReferencePresent,false);
console.log('ABPAS evidence graph tests: PASS');
