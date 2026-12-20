'use strict';

const PURPOSES = new Set(['SELF_USE', 'INVESTMENT', 'COMMERCIAL', 'FARMHOUSE', 'GENERAL']);
const PROJECTS = new Set(['BARELA', 'KATANGI', 'BOTH', 'NOT_SURE']);
const TIMELINES = new Set(['WITHIN_7_DAYS', 'WITHIN_30_DAYS', 'WITHIN_3_MONTHS', 'RESEARCHING']);
const VISITS = new Set(['YES', 'AFTER_CALL', 'NOT_YET']);

function normalize(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function initialIntake(senderId, now = new Date().toISOString()) {
  return {
    senderId: String(senderId),
    state: 'AWAITING_CONSENT',
    consentGrantedAt: null,
    consentPromptSentAt: null,
    consentText: null,
    name: null,
    purpose: null,
    budgetMax: null,
    location: null,
    preferredProject: null,
    timeline: null,
    siteVisit: null,
    propertyTypes: ['PLOT'],
    leadId: null,
    createdAt: now,
    updatedAt: now
  };
}

// A sender must explicitly reply YES after seeing the consent prompt. No CRM lead
// is created by this state machine; the caller creates one only when ready=true.
function advanceWhatsAppLeadIntake(current, rawText, now = new Date().toISOString()) {
  const text = normalize(rawText);
  const command = text.toUpperCase();
  const intake = { ...current, updatedAt: now };
  if (!text) return { intake, reply: 'कृपया टेक्स्ट में जवाब दें।', ready: false };
  if (command === 'STOP' || command === 'UNSUBSCRIBE') {
    intake.state = 'OPTED_OUT';
    return { intake, reply: 'ठीक है। WhatsApp पर आपकी enquiry प्रक्रिया रोक दी गई है। दोबारा शुरू करने के लिए START लिखें।', ready: false };
  }
  if (command === 'START' && ['OPTED_OUT', 'COMPLETED'].includes(intake.state)) {
    const fresh = initialIntake(intake.senderId, now);
    return { intake: fresh, reply: 'PropVeda पर property enquiry शुरू करने के लिए आपकी सहमति चाहिए। क्या हमारी टीम इस enquiry के संबंध में आपसे संपर्क कर सकती है? सहमति के लिए YES लिखें; मना करने के लिए NO।', ready: false };
  }
  if (intake.state === 'OPTED_OUT') {
    return { intake, reply: 'आपकी प्रक्रिया बंद है। दोबारा शुरू करने के लिए START लिखें।', ready: false };
  }
  if (command === 'NO' && intake.state !== 'COMPLETED') {
    intake.state = 'OPTED_OUT';
    return { intake, reply: 'ठीक है। आपकी सहमति दर्ज नहीं की गई और CRM lead नहीं बनाई जाएगी।', ready: false };
  }
  if (intake.state === 'AWAITING_CONSENT') {
    if (command === 'YES' && !intake.consentPromptSentAt) {
      return { intake, reply: 'PropVeda पर property enquiry शुरू करने के लिए आपकी सहमति चाहिए। क्या हमारी टीम इस enquiry के संबंध में आपसे संपर्क कर सकती है? सहमति के लिए YES लिखें; मना करने के लिए NO।', ready: false };
    }
    if (command === 'YES') {
      intake.state = 'AWAITING_NAME';
      intake.consentGrantedAt = now;
      intake.consentText = 'YES';
      return { intake, reply: 'धन्यवाद। कृपया अपना पूरा नाम लिखें।', ready: false };
    }
    return { intake, reply: 'PropVeda पर property enquiry शुरू करने के लिए आपकी सहमति चाहिए। क्या हमारी टीम इस enquiry के संबंध में आपसे संपर्क कर सकती है? सहमति के लिए YES लिखें; मना करने के लिए NO।', ready: false };
  }
  if (intake.state === 'AWAITING_NAME') {
    if (text.length < 2 || text.length > 80) return { intake, reply: 'कृपया 2 से 80 अक्षरों के बीच अपना नाम लिखें।', ready: false };
    intake.name = text;
    intake.state = 'AWAITING_PURPOSE';
    return { intake, reply: 'Property किस उद्देश्य से चाहिए? SELF_USE, INVESTMENT, COMMERCIAL, FARMHOUSE या GENERAL लिखें।', ready: false };
  }
  if (intake.state === 'AWAITING_PURPOSE') {
    if (!PURPOSES.has(command)) return { intake, reply: 'कृपया इनमें से एक लिखें: SELF_USE, INVESTMENT, COMMERCIAL, FARMHOUSE, GENERAL।', ready: false };
    intake.purpose = command;
    intake.state = 'AWAITING_BUDGET';
    return { intake, reply: 'आपका अधिकतम बजट रुपये में कितना है? केवल संख्या लिखें, जैसे 2500000।', ready: false };
  }
  if (intake.state === 'AWAITING_BUDGET') {
    const amount = Number(text.replace(/[₹, ]/g, ''));
    if (!Number.isFinite(amount) || amount < 100000 || amount > 1000000000) return { intake, reply: 'कृपया ₹1 लाख से ₹100 करोड़ के बीच अधिकतम बजट केवल संख्या में लिखें।', ready: false };
    intake.budgetMax = amount;
    intake.state = 'AWAITING_LOCATION';
    return { intake, reply: 'आप किस इलाके में property चाहते हैं? इलाके का नाम लिखें।', ready: false };
  }
  if (intake.state === 'AWAITING_LOCATION') {
    if (text.length < 2 || text.length > 100) return { intake, reply: 'कृपया इलाके का नाम 2 से 100 अक्षरों में लिखें।', ready: false };
    intake.location = text;
    intake.state = 'AWAITING_PROJECT';
    return { intake, reply: 'Project preference लिखें: BARELA, KATANGI, BOTH या NOT_SURE।', ready: false };
  }
  if (intake.state === 'AWAITING_PROJECT') {
    if (!PROJECTS.has(command)) return { intake, reply: 'कृपया BARELA, KATANGI, BOTH या NOT_SURE में से एक लिखें।', ready: false };
    intake.preferredProject = command;
    intake.state = 'AWAITING_TIMELINE';
    return { intake, reply: 'खरीदने की समय-सीमा लिखें: WITHIN_7_DAYS, WITHIN_30_DAYS, WITHIN_3_MONTHS या RESEARCHING।', ready: false };
  }
  if (intake.state === 'AWAITING_TIMELINE') {
    if (!TIMELINES.has(command)) return { intake, reply: 'कृपया WITHIN_7_DAYS, WITHIN_30_DAYS, WITHIN_3_MONTHS या RESEARCHING में से एक लिखें।', ready: false };
    intake.timeline = command;
    intake.state = 'AWAITING_VISIT';
    return { intake, reply: 'क्या आप site visit करना चाहेंगे? YES, AFTER_CALL या NOT_YET लिखें।', ready: false };
  }
  if (intake.state === 'AWAITING_VISIT') {
    if (!VISITS.has(command)) return { intake, reply: 'कृपया YES, AFTER_CALL या NOT_YET में से एक लिखें।', ready: false };
    intake.siteVisit = command;
    intake.state = 'COMPLETED';
    return { intake, reply: 'धन्यवाद। आपकी सहमति और enquiry details मिल गई हैं। हमारी टीम जानकारी जाँचकर आपसे संपर्क करेगी।', ready: true };
  }
  if (intake.state === 'COMPLETED') return { intake, reply: 'आपकी enquiry पहले ही दर्ज हो चुकी है। हमारी टीम आपसे संपर्क करेगी।', ready: false };
  return { intake, reply: 'इस enquiry को आगे बढ़ाने के लिए START लिखें।', ready: false };
}

module.exports = { initialIntake, advanceWhatsAppLeadIntake };
