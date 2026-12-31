'use strict';

function createAbpasImportHandler({
  searchRecords,
  propertyEvidenceCommandService,
  createId,
  createAuditRecord,
  publicPropertyView,
  now = () => new Date().toISOString()
}) {
  if (typeof searchRecords !== 'function' ||
      !propertyEvidenceCommandService ||
      typeof propertyEvidenceCommandService.importAbpasProfile !== 'function' ||
      typeof createId !== 'function' || typeof createAuditRecord !== 'function' ||
      typeof publicPropertyView !== 'function') {
    throw new TypeError('ABPAS import route dependencies are required.');
  }

  return async function importAbpasPropertyProfile(req, res) {
    try {
      const body = req.body || {};
      const area = String(body.area || '').trim().toUpperCase();
      const objectId = String(body.objectId || '').trim();
      const colony = String(body.colony || '').trim();
      const plotno = String(body.plotno || '').trim();
      const wardno = String(body.wardno || '').trim();
      if (!['BARELA', 'KATANGI'].includes(area) ||
          !/^\d+$/.test(objectId) || !colony || !plotno) {
        return res.status(400).json({
          error: 'Valid area, objectId, colony and plotno are required'
        });
      }

      const result = await searchRecords({
        area, colony, plotno, wardno: wardno || undefined, page: 1
      });
      if (!result || !result.ok || !Array.isArray(result.records)) {
        return res.status(502).json({ error: 'ABPAS source lookup failed' });
      }
      const matches = result.records.filter(record =>
        String(record.objectid) === objectId &&
        String(record.plotno || '').trim().toUpperCase() === plotno.toUpperCase()
      );
      if (matches.length !== 1) {
        return res.status(409).json({
          error: 'The exact ABPAS record could not be uniquely confirmed. No profile was created.',
          matchedRecords: matches.length
        });
      }

      const record = matches[0];
      const timestamp = now();
      const property = {
        id: createId('prop'),
        propertyId: 'NX-ABPAS-' + objectId,
        name: String(record.colony || colony) + ' · Plot ' + String(record.plotno || plotno),
        location: String(record.colony || colony) + ', ' +
          (area === 'KATANGI' ? 'Katangi' : 'Barela') + ', Jabalpur, Madhya Pradesh',
        district: 'Jabalpur',
        tehsil: area === 'KATANGI' ? 'Katangi' : 'Jabalpur',
        khasra: '',
        project: String(record.colony || colony),
        developer: '',
        propertyType: 'PLOT',
        ...(Number.isFinite(Number(record.plotarea_sqft)) && record.plotarea_sqft != null
          ? { size: Number(record.plotarea_sqft) } : {}),
        inventoryStatus: 'INACTIVE',
        recordType: 'PUBLIC_RECORD_REFERENCE',
        sourceKey: 'MP_ABPAS_ARCGIS',
        sourceRecordId: objectId,
        abpasRecord: record,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      const evidence = {
        id: createId('ev'),
        propertyId: property.id,
        dimension: 'PLANNING',
        observation: 'ABPAS public planning-table record: Area=' + area +
          ', Colony=' + String(record.colony || '') +
          ', Plot=' + String(record.plotno || '') +
          ', Ward=' + String(record.wardno || '') +
          ', Plot Area=' + String(record.plotarea ?? '') + ' sqm (' +
          String(record.plotarea_sqft ?? '') + ' sqft), Width=' +
          String(record.plotwidth ?? '') + ' m, Depth=' +
          String(record.plotdepth ?? '') + ' m, Land Use=' +
          String(record.landusename || '') + ', Sub Use=' +
          String(record.landsubusename || '') + ', Sanction No=' +
          String(record.sanctionno || '') + ', Signed Date=' +
          String(record.signeddate || '') + '.',
        source: 'Madhya Pradesh ABPAS public planning table',
        sourceKey: 'MP_ABPAS_ARCGIS',
        reference: 'https://urbangis.mp.gov.in/server/rest/services/temp_n/abpas_property_mview/FeatureServer/2/query#objectid=' + objectId,
        observedAt: result.checkedAt || timestamp,
        status: 'NOT_CHECKED',
        confidence: 'MEDIUM',
        verificationMethod: 'READ_ONLY_PUBLIC_ARCGIS_QUERY',
        rawEvidenceRef: JSON.stringify(record),
        notes: 'Imported public planning-table observation. Exact plot identity, current approval, title and ownership require independent verification. NO EVIDENCE ≠ NEGATIVE EVIDENCE.',
        createdAt: timestamp
      };
      const auditRecord = createAuditRecord('ABPAS_PUBLIC_RECORD_IMPORTED', property.id, {
        sourceKey: 'MP_ABPAS_ARCGIS', objectId, area, plotno
      });
      await propertyEvidenceCommandService.importAbpasProfile({
        property, evidenceRecord: evidence, auditRecord
      });
      return res.status(201).json({
        ok: true,
        property: publicPropertyView(property),
        propertyId: property.id,
        sourceRecordId: objectId,
        evidenceId: evidence.id,
        status: 'NOT_CHECKED',
        message: 'ABPAS record imported as a separate Property Profile and linked to PLANNING evidence.'
      });
    } catch (error) {
      if (error && error.status === 409) {
        return res.status(409).json({
          error: 'This ABPAS record is already imported.',
          propertyId: error.existingPropertyId
        });
      }
      if (error && error.status === 404) {
        return res.status(404).json({ error: 'Property not found' });
      }
      return res.status(500).json({ error: 'ABPAS import could not be completed' });
    }
  };
}

module.exports = { createAbpasImportHandler };
