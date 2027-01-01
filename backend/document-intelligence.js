const express = require('express');
const multer = require('multer');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

function hasValidSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mimeType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === 'image/webp') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

function createDocumentAnalysisRouter(options = {}) {
  const router = express.Router();
  const fetchImpl = options.fetch || global.fetch;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, parts: 6 },
    fileFilter(req, file, callback) {
      if (!ALLOWED_MIME.has(file.mimetype)) return callback(new Error('UNSUPPORTED_FILE_TYPE'));
      callback(null, true);
    }
  });

  router.post('/analyze-document', (req, res) => {
    // Defense in depth: authenticate before Multer reads the request body or Gemini is called.
    if (typeof options.isAuthorized !== 'function' || !options.isAuthorized(req)) {
      const configured = Boolean(String(process.env.LEAD_ADMIN_TOKEN || '').trim());
      return res.status(configured ? 401 : 503).json({
        error: configured ? 'Admin authorization required.' : 'Document analysis is disabled until LEAD_ADMIN_TOKEN is configured.'
      });
    }
    upload.single('document')(req, res, async error => {
      if (error) {
        const tooLarge = error.code === 'LIMIT_FILE_SIZE';
        return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'File exceeds the 10 MB limit.' : 'Upload must contain one PDF, JPEG, PNG, or WebP document.' });
      }
      if (!req.file) return res.status(400).json({ error: 'A document file is required in the document field.' });
      if (!hasValidSignature(req.file.buffer, req.file.mimetype)) {
        return res.status(400).json({ error: 'File content does not match its declared document type.' });
      }
      const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) return res.status(503).json({ error: 'Document analysis is not configured.' });
      if (typeof fetchImpl !== 'function') return res.status(503).json({ error: 'Document analysis service is unavailable.' });

      const model = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
      const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey);
      const prompt = [
        'Read this uploaded real-estate document and extract only text and clearly visible facts.',
        'Return a concise structured summary with document type, names, dates, property identifiers, amounts, clauses, and unclear or missing fields.',
        'For every extracted item, distinguish verbatim/visible text from interpretation.',
        'Do not infer ownership, title validity, approvals, encumbrances, legal clearance, authenticity, or current status.',
        'Do not mark anything VERIFIED. State that all extracted information requires human review against the original and authoritative records.',
        'If text is unreadable or absent, say so. NO EVIDENCE ≠ NEGATIVE EVIDENCE.'
      ].join(' ');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inline_data: { mime_type: req.file.mimetype, data: req.file.buffer.toString('base64') } }
              ]
            }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 4096 }
          })
        });
        if (!response.ok) {
          return res.status(response.status === 429 ? 503 : 502).json({
            error: response.status === 429 ? 'Document analysis is temporarily rate-limited.' : 'Document analysis provider returned an error.'
          });
        }
        const payload = await response.json();
        const extractedText = (payload.candidates || [])
          .flatMap(candidate => candidate.content?.parts || [])
          .map(part => typeof part.text === 'string' ? part.text : '')
          .filter(Boolean).join('\n').trim();
        if (!extractedText) return res.status(502).json({ error: 'No readable document text was returned. Please review the original manually.' });
        return res.json({
          status: 'REVIEW_REQUIRED',
          file: { mimeType: req.file.mimetype, sizeBytes: req.file.size },
          extractedText,
          verification: 'NOT_VERIFIED',
          retention: 'NOT_STORED_BY_THIS_ENDPOINT',
          principle: 'NO EVIDENCE ≠ NEGATIVE EVIDENCE',
          disclaimer: 'AI extraction can be incomplete or incorrect. It is not proof of ownership, title, authenticity, approval, or legal clearance.'
        });
      } catch (failure) {
        return res.status(failure.name === 'AbortError' ? 504 : 502).json({
          error: failure.name === 'AbortError' ? 'Document analysis timed out.' : 'Document analysis could not be completed.'
        });
      } finally {
        clearTimeout(timeout);
      }
    });
  });
  return router;
}

module.exports = { createDocumentAnalysisRouter, hasValidSignature, MAX_FILE_BYTES, ALLOWED_MIME };
