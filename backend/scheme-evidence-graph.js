function buildSchemeEvidenceGraph(record) {
  if (!record || !record.recordId || !record.scheme) {
    throw new Error('A valid scheme research record is required');
  }

  const schemeId = String(record.recordId);
  const schemeNodeId = `scheme:${schemeId}`;
  const nodes = [{
    id: schemeNodeId,
    type: 'SCHEME',
    label: record.scheme.name || schemeId,
    meta: {
      schemeNumber: record.scheme.schemeNumber || null,
      authority: record.jurisdiction?.authority || null,
      areaAcres: record.scheme.areaAcres ?? null,
      developmentStatus: record.scheme.developmentStatus || null,
      recordType: record.recordType || 'SCHEME_LEVEL_RESEARCH',
      schemeLevelVerification: record.decision?.schemeLevel || 'NOT_ASSESSED',
      developmentStatusEvidenceStatus: (Array.isArray(record.evidence) ? record.evidence : []).find(item => item.dimension === 'SCHEME_IDENTITY')?.status || 'NO_EVIDENCE',
      individualPlotVerification: record.decision?.individualPlotVerification || 'NOT_STARTED',
      buyDecision: record.decision?.buyDecision || 'NOT_ASSESSED'
    }
  }];
  const edges = [];
  const sourceChecks = Array.isArray(record.sourceChecks) ? record.sourceChecks : [];
  const gaps = Array.isArray(record.verificationGaps) ? record.verificationGaps : [];
  const evidence = Array.isArray(record.evidence) ? record.evidence : [];

  evidence.forEach((item, index) => {
    const id = item.id || `evidence_${index + 1}`;
    const evidenceId = `evidence:${id}`;
    nodes.push({
      id: evidenceId,
      type: 'EVIDENCE',
      label: item.source || 'Unspecified source',
      meta: {
        dimension: item.dimension || 'SCHEME_IDENTITY',
        status: item.status || 'NOT_CHECKED',
        confidence: item.confidence || 'UNKNOWN',
        sourceType: item.sourceType || 'UNKNOWN',
        notes: item.notes || ''
      }
    });
    edges.push({ from: schemeNodeId, to: evidenceId, type: 'SUPPORTED_BY' });
  });

  sourceChecks.forEach((item, index) => {
    const id = `source_check:${index + 1}`;
    nodes.push({
      id,
      type: 'SOURCE_CHECK',
      label: item.source || 'Unnamed source',
      meta: {
        status: item.status || 'NOT_CHECKED',
        observedResult: item.observedResult || '',
        url: item.url || ''
      }
    });
    edges.push({ from: schemeNodeId, to: id, type: 'CHECKED_AGAINST' });
  });

  gaps.forEach((gap, index) => {
    const id = `verification_gap:${index + 1}`;
    nodes.push({
      id,
      type: 'VERIFICATION_GAP',
      label: String(gap),
      meta: { status: 'PENDING' }
    });
    edges.push({ from: schemeNodeId, to: id, type: 'HAS_OPEN_GAP' });
  });

  return {
    generatedAt: new Date().toISOString(),
    schemeId,
    schemeReference: record.scheme.schemeNumber || null,
    nodes,
    edges,
    summary: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      evidenceCount: evidence.length,
      unavailableSourceCount: sourceChecks.filter(x => /UNAVAILABLE|404|STALE/i.test(String(x.status || '') + ' ' + String(x.observedResult || ''))).length,
      openVerificationGaps: gaps.length,
      verificationStatus: record.decision?.schemeLevel || 'NOT_ASSESSED',
      individualPlotVerification: record.decision?.individualPlotVerification || 'NOT_STARTED'
    },
    principles: [
      'A scheme-level record does not verify an individual plot or its ownership.',
      'User-transcribed information is not independently verified until the original source is captured.',
      'NO EVIDENCE is not NEGATIVE EVIDENCE.'
    ]
  };
}

module.exports = { buildSchemeEvidenceGraph };
