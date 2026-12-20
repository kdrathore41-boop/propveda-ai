'use strict';

const assert = require('node:assert/strict');
const { initialIntake, advanceWhatsAppLeadIntake } = require('./whatsapp-lead-intake');

let state = initialIntake('919876543210', '2026-12-20T00:00:00.000Z');
let result = advanceWhatsAppLeadIntake(state, 'YES');
assert.equal(result.intake.state, 'AWAITING_CONSENT', 'YES before consent prompt delivery must not grant consent');
assert.equal(result.intake.consentGrantedAt, null);
state.consentPromptSentAt = '2026-12-20T00:00:01.000Z';
result = advanceWhatsAppLeadIntake(state, 'YES');
assert.equal(result.intake.state, 'AWAITING_NAME');
assert.ok(result.intake.consentGrantedAt);
state = result.intake;

const answers = ['Aarav Sharma', 'INVESTMENT', '2500000', 'Jabalpur', 'BARELA', 'WITHIN_30_DAYS', 'AFTER_CALL'];
for (const answer of answers) {
  result = advanceWhatsAppLeadIntake(state, answer);
  state = result.intake;
}
assert.equal(result.ready, true);
assert.equal(state.state, 'COMPLETED');
assert.equal(state.name, 'Aarav Sharma');
assert.equal(state.budgetMax, 2500000);
assert.equal(state.preferredProject, 'BARELA');
assert.equal(state.siteVisit, 'AFTER_CALL');

let optedOut = advanceWhatsAppLeadIntake(initialIntake('919876543210'), 'NO');
assert.equal(optedOut.intake.state, 'OPTED_OUT');
assert.equal(optedOut.ready, false);
assert.match(optedOut.reply, /CRM lead नहीं बनाई जाएगी/);

let stop = advanceWhatsAppLeadIntake(initialIntake('919876543210'), 'STOP');
assert.equal(stop.intake.state, 'OPTED_OUT');

let invalidBudget = advanceWhatsAppLeadIntake({ ...initialIntake('1'), state: 'AWAITING_BUDGET' }, 'abc');
assert.equal(invalidBudget.intake.state, 'AWAITING_BUDGET');
assert.equal(invalidBudget.ready, false);

console.log('WhatsApp lead intake tests passed.');
