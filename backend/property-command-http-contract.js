'use strict';

// Keeps existing Express response contracts stable when routes move to
// asynchronous transactional command services.
function mapPropertyCommandError(error) {
  const message = error && typeof error.message === 'string' ? error.message : '';
  if (error && error.status === 404) {
    return { statusCode: 404, body: { error: message || 'Property not found' } };
  }
  if (error && error.status === 409) {
    const body = { error: message || 'Property conflict' };
    if (typeof error.existingPropertyId === 'string') {
      body.existingPropertyId = error.existingPropertyId;
    }
    return { statusCode: 409, body };
  }
  if (error instanceof TypeError) {
    if (message.startsWith('Unsupported property fields: ')) {
      return {
        statusCode: 400,
        body: {
          error: 'Unsupported property fields',
          fields: message.slice('Unsupported property fields: '.length).split(', ')
        }
      };
    }
    return { statusCode: 400, body: { error: message || 'Invalid property command' } };
  }
  return {
    statusCode: 500,
    body: { error: 'Property command could not be completed', code: 'PROPERTY_COMMAND_FAILED' }
  };
}

module.exports = { mapPropertyCommandError };
