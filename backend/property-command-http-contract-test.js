'use strict';

const assert = require('assert');
const { mapPropertyCommandError } = require('./property-command-http-contract');

assert.deepStrictEqual(mapPropertyCommandError(Object.assign(new Error('Property not found.'), { status: 404 })), {
  statusCode: 404, body: { error: 'Property not found.' }
});
assert.deepStrictEqual(mapPropertyCommandError(Object.assign(new Error('Duplicate property.'), {
  status: 409, existingPropertyId: 'PV-1'
})), {
  statusCode: 409, body: { error: 'Duplicate property.', existingPropertyId: 'PV-1' }
});
assert.deepStrictEqual(mapPropertyCommandError(new TypeError('Property name cannot be empty.')), {
  statusCode: 400, body: { error: 'Property name cannot be empty.' }
});
assert.deepStrictEqual(mapPropertyCommandError(new TypeError('Unsupported property fields: secret, foo')), {
  statusCode: 400, body: { error: 'Unsupported property fields', fields: ['secret', 'foo'] }
});
assert.deepStrictEqual(mapPropertyCommandError(new Error('database password leaked internally')), {
  statusCode: 500,
  body: { error: 'Property command could not be completed', code: 'PROPERTY_COMMAND_FAILED' }
});
console.log('Property command HTTP contract tests: PASS');
