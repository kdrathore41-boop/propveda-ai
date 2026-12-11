const REQUIRED_STAGES = [
  { key:'LOAN_REPAYMENT', label:'Loan repayment / no-dues evidence' },
  { key:'RECONVEYANCE', label:'Mortgage re-conveyance / release instrument' },
  { key:'LENDER_TRANSMISSION', label:'Lender transmission evidence, where applicable' },
  { key:'REGISTRATION_FILING', label:'Registration-office filing evidence, where applicable' }
];

function buildMortgageClosureReadiness(evidence = []) {
  const rows = evidence.filter(item => String(item.dimension || '').toUpperCase() === 'MORTGAGE_CLOSURE');
  const byStage = new Map(rows.map(item => [String(item.closureStage || item.evidenceType || '').toUpperCase(), item]));
  const stages = REQUIRED_STAGES.map(stage => {
    const item = byStage.get(stage.key);
    return {
      stage:stage.key,
      label:stage.label,
      state:!item ? 'NOT_CHECKED' :
        item.status === 'VERIFIED' ? 'SUPPORTED' :
        item.status === 'CONFLICTING' ? 'CONFLICTING' :
        item.status === 'UNRESOLVED' ? 'REQUIRES_REVIEW' :
        item.status === 'NOT_CHECKED' ? 'NOT_CHECKED' : 'RECORDED_NOT_VERIFIED',
      evidenceId:item?.id || null,
      source:item?.source || item?.sourceKey || null,
      documentDate:item?.documentDate || item?.date || null
    };
  });
  const conflict = stages.some(x => x.state === 'CONFLICTING');
  const allSupported = stages.every(x => x.state === 'SUPPORTED');
  const anyRecorded = stages.some(x => x.evidenceId);
  const state = conflict ? 'CONFLICTING' : allSupported ? 'SUPPORTED' : anyRecorded ? 'PARTIALLY_SUPPORTED' : 'NOT_CHECKED';
  return {
    state,
    stages,
    supportedStageCount:stages.filter(x => x.state === 'SUPPORTED').length,
    totalStages:REQUIRED_STAGES.length,
    blocker:state === 'CONFLICTING' || state === 'PARTIALLY_SUPPORTED',
    principle:'Loan repayment evidence alone does not establish mortgage release or clear title. Missing evidence is not negative evidence.',
    legalReviewRequired:true
  };
}

module.exports = { buildMortgageClosureReadiness, REQUIRED_STAGES };
