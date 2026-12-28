async function executeAuditedSourceOperation({
  audit, operation, entityId, sourceKey, transport, correlationId, execute,
  isSuccess = value => value?.ok === true,
  successDetails = () => ({})
}) {
  if (typeof audit !== 'function' || typeof execute !== 'function') {
    throw new TypeError('audit and execute functions are required');
  }
  const details = { sourceKey, transport, correlationId };
  // If the REQUESTED event cannot be persisted, the external operation is not started.
  audit(operation + '_REQUESTED', entityId, details);
  return (async () => {
    let result;
    let executionError;
    try {
      result = await execute();
    } catch (error) {
      executionError = error;
    }
    if (executionError || !isSuccess(result)) {
      // An audit failure is allowed to propagate; callers must not report success without it.
      audit(operation + '_FAILED', entityId, {
        ...details,
        errorName: executionError?.name || null,
        errorCode: executionError?.code || result?.errorCode || null,
        outcome: 'FAILED'
      });
      return { ok: false, result, error: executionError || null, correlationId };
    }
    audit(operation + '_SUCCEEDED', entityId, { ...details, ...successDetails(result), outcome: 'SUCCEEDED' });
    return { ok: true, result, correlationId };
  })();
}
module.exports = { executeAuditedSourceOperation };
