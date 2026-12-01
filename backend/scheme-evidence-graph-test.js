// Focused tests for the JDA scheme-level evidence graph.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildSchemeEvidenceGraph } = require('./scheme-evidence-graph');

const recordPath = path.join(__dirname, '..', 'data', 'jda_scheme_6_research.json');
const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
const graph = buildSchemeEvidenceGraph(record);

assert.strictEqual(graph.schemeId, 'jda_scheme_6_sanjeevni_nagar');
assert.strictEqual(graph.schemeReference, '6');
assert.strictEqual(graph.summary.nodeCount, graph.nodes.length);
assert.strictEqual(graph.summary.edgeCount, graph.edges.length);
assert.strictEqual(graph.summary.evidenceCount, 1);
assert.strictEqual(graph.summary.unavailableSourceCount, 2);
assert.strictEqual(graph.summary.openVerificationGaps, 6);
assert.strictEqual(graph.summary.verificationStatus, 'PARTIAL');
assert.strictEqual(graph.summary.individualPlotVerification, 'NOT_STARTED');
const schemeNode = graph.nodes.find(node => node.type === 'SCHEME');
assert.strictEqual(schemeNode.meta.schemeLevelVerification, 'PARTIAL');
assert.strictEqual(schemeNode.meta.developmentStatusEvidenceStatus, 'RECORDED_NOT_INDEPENDENTLY_VERIFIED');
assert.strictEqual(schemeNode.meta.individualPlotVerification, 'NOT_STARTED');
assert.strictEqual(schemeNode.meta.buyDecision, 'NOT_ASSESSED');

const nodeIds = new Set(graph.nodes.map(node => node.id));
for (const edge of graph.edges) {
  assert(nodeIds.has(edge.from), `Missing edge source node: ${edge.from}`);
  assert(nodeIds.has(edge.to), `Missing edge target node: ${edge.to}`);
}
assert(graph.nodes.some(node => node.type === 'EVIDENCE' && node.meta.sourceType === 'USER_PROVIDED_TRANSCRIPTION'));
assert(graph.principles.includes('NO EVIDENCE is not NEGATIVE EVIDENCE.'));
assert(!graph.principles.some(text => /ownership verified|title verified/i.test(text)));

// Defensive input checks: invalid records fail clearly; optional collections may be absent.
assert.throws(() => buildSchemeEvidenceGraph(null), /valid scheme research record/i);
assert.throws(() => buildSchemeEvidenceGraph({ recordId: 'missing-scheme' }), /valid scheme research record/i);
const minimalGraph = buildSchemeEvidenceGraph({ recordId: 'minimal', scheme: { schemeNumber: 'X', name: 'Test Scheme' } });
assert.strictEqual(minimalGraph.summary.evidenceCount, 0);
assert.strictEqual(minimalGraph.summary.openVerificationGaps, 0);
assert.strictEqual(minimalGraph.summary.unavailableSourceCount, 0);
assert.strictEqual(minimalGraph.summary.individualPlotVerification, 'NOT_STARTED');

// Building the graph must not modify the source research record.
const beforeBuild = JSON.stringify(record);
buildSchemeEvidenceGraph(record);
assert.strictEqual(JSON.stringify(record), beforeBuild);

console.log('JDA scheme evidence graph tests: PASS');
