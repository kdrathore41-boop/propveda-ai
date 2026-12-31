'use strict';

const { nextReportVersion } = require('./report-integrity');

function createReportCommandService({ transactionRunner }) {
  if (!transactionRunner || typeof transactionRunner.run !== 'function') {
    throw new TypeError('A configured Narmada transaction runner is required.');
  }

  async function saveReport({ report, requestedPropertyId, auditRecord, crmEvent }) {
    if (!report || typeof report.reportId !== 'string' || !report.reportId.trim() ||
        !report.property || typeof report.property.id !== 'string' || !report.property.id.trim() ||
        typeof requestedPropertyId !== 'string' || !requestedPropertyId.trim()) {
      throw new TypeError('A report with reportId, property identity, and requested property ID is required.');
    }
    if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id.trim() ||
        auditRecord.action !== 'REPORT_GENERATED' || auditRecord.entityId !== requestedPropertyId ||
        !auditRecord.details || auditRecord.details.reportId !== report.reportId) {
      throw new TypeError('A matching REPORT_GENERATED audit record is required.');
    }
    if (!crmEvent || typeof crmEvent.id !== 'string' || !crmEvent.id.trim() ||
        crmEvent.type !== 'REPORT_GENERATED' || crmEvent.entityId !== requestedPropertyId ||
        !crmEvent.payload || crmEvent.payload.reportId !== report.reportId) {
      throw new TypeError('A matching REPORT_GENERATED CRM event is required.');
    }

    return transactionRunner.run(
      ['properties', 'reports', 'audit', 'crm_events'],
      snapshot => {
        const property = snapshot.properties.find(row =>
          row && (row.id === requestedPropertyId || row.propertyId === requestedPropertyId));
        if (!property || property.id !== report.property.id) {
          const error = new Error('Property not found or report property identity mismatch.');
          error.status = 404;
          throw error;
        }
        if (snapshot.reports.some(row => row &&
            (row.reportId === report.reportId || row.id === report.reportId))) {
          const error = new Error('Report already exists.');
          error.status = 409;
          throw error;
        }
        const saved = {
          ...report,
          version: nextReportVersion(snapshot.reports, property.id),
          status: 'GENERATED',
          delivery: 'IN_APP',
          createdAt: report.createdAt || new Date().toISOString()
        };
        return {
          reports: [...snapshot.reports, saved].slice(-2000),
          audit: [...snapshot.audit, auditRecord].slice(-1000),
          crm_events: [...snapshot.crm_events, crmEvent].slice(-1000)
        };
      }
    );
  }

  return Object.freeze({ saveReport });
}

module.exports = { createReportCommandService };
