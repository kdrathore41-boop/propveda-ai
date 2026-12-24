
'use strict';

// Narmada X - Legal Intelligence Foundation
// Official-source-first legal research registry.
// No legal update is treated as verified automatically.

const LEGAL_SOURCES = [
  {
    id: 'INDIA_CODE',
    name: 'India Code',
    authority: 'Government of India',
    url: 'https://www.indiacode.nic.in/',
    type: 'CENTRAL_LAWS',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'CENTRAL_GAZETTE',
    name: 'Central e-Gazette',
    authority: 'Government of India',
    url: 'https://egazette.gov.in/',
    type: 'CENTRAL_NOTIFICATIONS',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_GAZETTE',
    name: 'Madhya Pradesh Government Press',
    authority: 'Government of Madhya Pradesh',
    url: 'https://govtpressmp.nic.in/',
    type: 'STATE_GAZETTE',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_RERA',
    name: 'Madhya Pradesh RERA',
    authority: 'MP Real Estate Regulatory Authority',
    url: 'https://rera.mp.gov.in/',
    type: 'REAL_ESTATE_REGULATION',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_BHULEKH',
    name: 'MP Bhulekh',
    authority: 'MP Land Records Department',
    url: 'https://mpbhulekh.gov.in/',
    type: 'LAND_RECORDS',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_SAMPADA',
    name: 'MP Registration and Stamps',
    authority: 'MP Registration Department',
    url: 'https://sampada.mpigr.gov.in/',
    type: 'REGISTRATION_STAMPS',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_TOWN_PLANNING',
    name: 'MP Town and Country Planning',
    authority: 'Government of Madhya Pradesh',
    url: 'https://mptownplan.gov.in/',
    type: 'LAND_USE_PLANNING',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'MP_HIGH_COURT',
    name: 'Madhya Pradesh High Court',
    authority: 'High Court of Madhya Pradesh',
    url: 'https://mphc.gov.in/',
    type: 'COURT_JUDGMENTS',
    enabled: true,
    liveFetch: false
  },
  {
    id: 'SUPREME_COURT',
    name: 'Supreme Court of India',
    authority: 'Supreme Court of India',
    url: 'https://www.sci.gov.in/',
    type: 'COURT_JUDGMENTS',
    enabled: true,
    liveFetch: false
  }
];

const LEGAL_ACTS = [
  {
    id: 'RERA_2016',
    name: 'Real Estate (Regulation and Development) Act, 2016',
    jurisdiction: 'CENTRAL',
    topics: ['PROJECT_REGISTRATION', 'PROMOTER', 'BUYER_RIGHTS']
  },
  {
    id: 'TRANSFER_PROPERTY_1882',
    name: 'Transfer of Property Act, 1882',
    jurisdiction: 'CENTRAL',
    topics: ['PROPERTY_TRANSFER', 'SALE', 'LEASE', 'MORTGAGE']
  },
  {
    id: 'REGISTRATION_1908',
    name: 'Registration Act, 1908',
    jurisdiction: 'CENTRAL',
    topics: ['REGISTRATION', 'DOCUMENTS', 'DEEDS']
  },
  {
    id: 'STAMP_1899',
    name: 'Indian Stamp Act, 1899',
    jurisdiction: 'CENTRAL',
    topics: ['STAMP_DUTY', 'INSTRUMENTS']
  },
  {
    id: 'SPECIFIC_RELIEF_1963',
    name: 'Specific Relief Act, 1963',
    jurisdiction: 'CENTRAL',
    topics: ['CONTRACT', 'PROPERTY_REMEDIES']
  },
  {
    id: 'LIMITATION_1963',
    name: 'Limitation Act, 1963',
    jurisdiction: 'CENTRAL',
    topics: ['LEGAL_CLAIMS', 'LIMITATION']
  },
  {
    id: 'EASEMENTS_1882',
    name: 'Indian Easements Act, 1882',
    jurisdiction: 'CENTRAL',
    topics: ['RIGHT_OF_WAY', 'EASEMENT']
  },
  {
    id: 'SARFAESI_2002',
    name: 'SARFAESI Act, 2002',
    jurisdiction: 'CENTRAL',
    topics: ['MORTGAGE', 'SECURED_ASSETS']
  },
  {
    id: 'MP_LAND_REVENUE_CODE_1959',
    name: 'Madhya Pradesh Land Revenue Code, 1959',
    jurisdiction: 'MADHYA_PRADESH',
    topics: ['KHASRA', 'B1', 'MUTATION', 'DIVERSION']
  },
  {
    id: 'MP_BHOOMI_VIKAS_RULES',
    name: 'MP Bhumi Vikas Rules',
    jurisdiction: 'MADHYA_PRADESH',
    topics: ['BUILDING_PERMISSION', 'DEVELOPMENT']
  },
  {
    id: 'MP_NAGAR_TATHA_GRAM_NIVESHA',
    name: 'MP Nagar Tatha Gram Nivesh Adhiniyam, 1973',
    jurisdiction: 'MADHYA_PRADESH',
    topics: ['TOWN_PLANNING', 'LAND_USE', 'LAYOUT']
  },
  {
    id: 'MP_NAGAR_PALIKA_COLONY_RULES_2021',
    name: 'Madhya Pradesh Nagar Palika (Colony Development) Rules, 2021',
    jurisdiction: 'MADHYA_PRADESH',
    recordType: 'RULES',
    currentnessStatus: 'NOT_ASSESSED',
    relatedInstrumentId: 'MP_NAGAR_PALIKA_COLONY_RULES_2021',
    topics: ['COLONY_DEVELOPMENT', 'COLONIZER', 'LAYOUT_APPROVAL']
  }
];

// Separate MP instruments listed by the official Town & Country Planning Directorate.
// SOURCE_FOUND means the official index identifies the instrument; it does not mean
// the full text or amendment history has been independently reviewed.
const MP_INSTRUMENT_INDEX = 'https://mptownplan.gov.in/colonizer.html';
const LEGAL_INSTRUMENTS = [
  { id: 'MP_NAGAR_PALIKA_COLONY_RULES_2021', title: 'Madhya Pradesh Nagar Palika (Colony Development) Rules, 2021', recordType: 'RULES', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2022-01-13', gazetteNumber: '29', notificationNumber: '1-15/2021/18-3', currentnessStatus: 'NOT_ASSESSED', amendmentReferences: ['2023-05-26'], note: 'Final rules notification; a 2023 amendment is separately indexed. Overall currentness and full amendment history remain unassessed.' },
  { id: 'MP_NAGAR_PALIKA_COLONY_RULES_AMENDMENT_2023', title: 'Madhya Pradesh Nagar Palika (Colony Development) Rules, 2021 (Amendment)', recordType: 'AMENDMENT_RULES', jurisdiction: 'MADHYA_PRADESH', notificationDate: '2023-05-25', gazetteDate: '2023-05-26', gazetteNumber: '21', notificationNumber: '12 F 1-15/2021/18-3', affectedProvisions: ['Rule 23(3)', 'Rule 23(6)'], officialDocumentUrl: 'https://mphc.gov.in/PDF/web_pdf/CI/A-3370.pdf', verificationStatus: 'OFFICIAL_GAZETTE_COPY_LOCATED', fullTextRetrieved: false, note: 'Gazette copy hosted on the official Madhya Pradesh High Court website; document located, but complete text extraction and legal review remain pending.' },
  { id: 'MP_NAGAR_TATHA_GRAM_NIVESHA_AMENDMENT_2017', title: 'Madhya Pradesh Nagar Tatha Gram Nivesh (Amendment) Act, 2017', recordType: 'AMENDMENT_ACT', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2017-04-20' },
  { id: 'MP_NAGAR_TATHA_GRAM_NIVESHA_AMENDMENT_VALIDATION_2016', title: 'Madhya Pradesh Nagar Tatha Gram Nivesh (Amendment and Validation) Act, 2016', recordType: 'AMENDMENT_ACT', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2017-01-11' },
  { id: 'MP_GRAM_PANCHAYAT_COLONY_RULES_2014', title: 'Madhya Pradesh Gram Panchayat (Development of Colonies) Rules, 2014', recordType: 'RULES', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2014-12-24' },
  { id: 'MP_PANCHAYAT_ACT_CHAPTER_6A', title: 'Madhya Pradesh Panchayat Raj Evam Gram Swaraj Adhiniyam, 1993 - Chapter 6-A (Colony Construction)', recordType: 'ACT_PROVISION', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2013-04-24' },
  { id: 'MP_MUNICIPAL_CORPORATION_ACT_SECTION_292A', title: 'Madhya Pradesh Municipal Corporation Act, 1956 - Section 292-A (Colonizer or Builder Registration)', recordType: 'ACT_PROVISION', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2010-04-19' },
  { id: 'MP_NAGAR_PALIKA_COLONIZER_RULES_1998', title: 'Madhya Pradesh Nagar Palika (Registration of Colonizer, Terms and Conditions) Rules, 1998', recordType: 'RULES', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '1998-05-01', currentnessStatus: 'NOT_ASSESSED', amendmentReferences: ['1998-07-17', '1998-10-21', '2000-07-03', '2011-06-06', '2020-03-17'], note: 'The official index lists amendments through 17 March 2020. Do not label these rules repealed or superseded without an express repeal/commencement check.' },
  { id: 'MP_LAND_REVENUE_CODE_SECTIONS_59_172', title: 'Madhya Pradesh Land Revenue Code, 1959 - Sections 59 and 172', recordType: 'ACT_PROVISION', jurisdiction: 'MADHYA_PRADESH', gazetteDate: null },
  { id: 'MP_LAND_DIVERSION_RULES_1962', title: 'Madhya Pradesh Land Diversion Rules, 1962', recordType: 'RULES', jurisdiction: 'MADHYA_PRADESH', gazetteDate: '2015-03-26' }
].map(item => ({
  ...item,
  officialIndexUrl: MP_INSTRUMENT_INDEX,
  officialDocumentUrl: item.officialDocumentUrl || null,
  verificationStatus: item.verificationStatus || 'SOURCE_FOUND',
  currentnessStatus: item.currentnessStatus || 'NOT_ASSESSED',
  amendmentReferences: [...(item.amendmentReferences || [])],
  affectedProvisions: [...(item.affectedProvisions || [])],
  fullTextRetrieved: item.fullTextRetrieved === true,
  documentLocated: Boolean(item.officialDocumentUrl),
  amendmentHistoryChecked: false,
  legalReviewRequired: true
}));

function listLegalInstruments(jurisdiction) {
  const filter = String(jurisdiction || '').toUpperCase();
  return LEGAL_INSTRUMENTS
    .filter(item => !filter || item.jurisdiction === filter)
    .map(item => ({ ...item }));
}

const UPDATE_STATUSES = [
  'PENDING_REVIEW',
  'UNDER_REVIEW',
  'VERIFIED',
  'REJECTED',
  'SUPERSEDED'
];

function listLegalSources() {
  return LEGAL_SOURCES.map(source => ({ ...source }));
}

function listLegalActs(jurisdiction) {
  const filter = String(jurisdiction || '').toUpperCase();

  return LEGAL_ACTS
    .filter(act => !filter || act.jurisdiction === filter)
    .map(act => ({ ...act, topics: [...act.topics] }));
}

function getLegalOverview() {
  return {
    product: 'Narmada X',
    module: 'Legal Intelligence',
    version: '1.0.0',
    sourceCount: LEGAL_SOURCES.length,
    lawCatalogCount: LEGAL_ACTS.length,
    relatedInstrumentCount: LEGAL_INSTRUMENTS.length,
    centralLaws: LEGAL_ACTS.filter(
      x => x.jurisdiction === 'CENTRAL'
    ).length,
    madhyaPradeshLaws: LEGAL_ACTS.filter(
      x => x.jurisdiction === 'MADHYA_PRADESH'
    ).length,
    liveMonitoringEnabled: false,
    automaticVerificationEnabled: false,
    updateStatuses: [...UPDATE_STATUSES],
    principle: 'NO EVIDENCE IS NOT NEGATIVE EVIDENCE'
  };
}

function validateLegalUpdate(input = {}) {
  const errors = [];

  const title = String(input.title || '').trim();
  const sourceUrl = String(input.sourceUrl || '').trim();
  const authority = String(input.authority || '').trim();
  const notificationNumber = String(
    input.notificationNumber || ''
  ).trim();

  if (!title) errors.push('Document title is required.');
  if (!authority) errors.push('Issuing authority is required.');
  if (!notificationNumber) {
    errors.push('Notification or document number is required.');
  }

  try {
    const parsed = new URL(sourceUrl);
    if (parsed.protocol !== 'https:') {
      errors.push('Only HTTPS official source URLs are accepted.');
    }
  } catch {
    errors.push('A valid official source URL is required.');
  }

  const publicationDate = input.publicationDate || null;
  if (
    publicationDate &&
    Number.isNaN(Date.parse(publicationDate))
  ) {
    errors.push('Invalid publication date.');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function createLegalUpdateDraft(input = {}) {
  const validation = validateLegalUpdate(input);

  if (!validation.valid) {
    return {
      accepted: false,
      status: 'REJECTED',
      errors: validation.errors
    };
  }

  return {
    accepted: true,
    status: 'PENDING_REVIEW',
    document: {
      title: String(input.title).trim(),
      authority: String(input.authority).trim(),
      sourceUrl: String(input.sourceUrl).trim(),
      notificationNumber: String(
        input.notificationNumber
      ).trim(),
      publicationDate: input.publicationDate || null,
      effectiveDate: input.effectiveDate || null,
      documentType: input.documentType || 'NOTIFICATION',
      summary: input.summary || '',
      verified: false,
      reviewedBy: null,
      createdAt: new Date().toISOString()
    },
    message: 'Awaiting independent official-source review.'
  };
}

module.exports = {
  listLegalSources,
  listLegalActs,
  listLegalInstruments,
  getLegalOverview,
  validateLegalUpdate,
  createLegalUpdateDraft,
  UPDATE_STATUSES
};
