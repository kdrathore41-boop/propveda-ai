'use strict';

const ALLOWED_FIELDS = new Set([
  'name', 'location', 'district', 'tehsil', 'khasra', 'project', 'developer',
  'propertyType', 'type', 'price', 'askingPrice', 'size', 'area', 'purpose', 'coordinates'
]);
const TEXT_FIELDS = ['name', 'location', 'district', 'tehsil', 'khasra', 'project', 'developer'];
const PROPERTY_TYPES = new Set(['PLOT', 'HOUSE', 'DUPLEX', 'FARMLAND', 'FLAT', 'COMMERCIAL']);
const PURPOSES = new Set(['SELF_USE', 'INVESTMENT', 'COMMERCIAL', 'FARMHOUSE', 'GENERAL']);

function invalid(message) { throw new TypeError(message); }

function normalizePropertyPatch(body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const keys = Object.keys(input);
  const unknown = keys.filter(key => !ALLOWED_FIELDS.has(key));
  if (unknown.length) invalid('Unsupported property fields: ' + unknown.join(', '));
  if (!keys.length) invalid('At least one property field is required');

  const output = {};
  for (const key of TEXT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
    const value = String(input[key] == null ? '' : input[key]).trim();
    if ((key === 'name' || key === 'location') && !value) invalid(key + ' cannot be empty');
    output[key] = value;
  }

  if (Object.prototype.hasOwnProperty.call(input, 'propertyType') ||
      Object.prototype.hasOwnProperty.call(input, 'type')) {
    const value = String(input.propertyType ?? input.type ?? '').trim().toUpperCase();
    if (!PROPERTY_TYPES.has(value)) {
      invalid('propertyType must be one of PLOT, HOUSE, DUPLEX, FARMLAND, FLAT, COMMERCIAL');
    }
    output.propertyType = value;
  }

  for (const [canonical, alias] of [['price', 'askingPrice'], ['size', 'area']]) {
    if (!Object.prototype.hasOwnProperty.call(input, canonical) &&
        !Object.prototype.hasOwnProperty.call(input, alias)) continue;
    const raw = input[canonical] ?? input[alias];
    if (raw === '') {
      output[canonical] = undefined; // JSON persistence omits cleared numeric fields.
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) invalid(canonical + ' must be a non-negative number');
    output[canonical] = value;
  }

  if (Object.prototype.hasOwnProperty.call(input, 'purpose')) {
    const value = String(input.purpose == null ? '' : input.purpose).trim().toUpperCase();
    if (value && !PURPOSES.has(value)) invalid('purpose is not supported');
    output.purpose = value || undefined;
  }

  if (Object.prototype.hasOwnProperty.call(input, 'coordinates')) {
    if (input.coordinates === null) output.coordinates = null;
    else {
      const lat = Number(input.coordinates && input.coordinates.lat);
      const lng = Number(input.coordinates && input.coordinates.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
          lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        invalid('coordinates must contain valid latitude and longitude');
      }
      output.coordinates = { lat, lng };
    }
  }
  return output;
}


function normalizePropertyCreate(body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const name = String(input.name || '').trim();
  const location = String(input.location || '').trim();
  if (!name || !location) invalid('name and location are required');

  const propertyType = String(input.propertyType || input.type || '').trim().toUpperCase();
  if (propertyType && !PROPERTY_TYPES.has(propertyType)) {
    invalid('propertyType must be one of PLOT, HOUSE, DUPLEX, FARMLAND, FLAT, COMMERCIAL');
  }
  const numberField = (value, label) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) invalid(label + ' must be a non-negative number');
    return parsed;
  };
  const price = numberField(input.price ?? input.askingPrice, 'price');
  const size = numberField(input.size ?? input.area, 'size');
  const purpose = String(input.purpose || '').trim().toUpperCase();
  if (purpose && !PURPOSES.has(purpose)) {
    invalid('purpose must be one of SELF_USE, INVESTMENT, COMMERCIAL, FARMHOUSE, GENERAL');
  }
  let coordinates = null;
  if (input.coordinates != null) {
    const lat = Number(input.coordinates.lat);
    const lng = Number(input.coordinates.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      invalid('coordinates must contain valid latitude and longitude');
    }
    coordinates = { lat, lng };
  }
  return {
    ...input,
    name,
    location,
    district: String(input.district || 'Jabalpur').trim(),
    tehsil: String(input.tehsil || '').trim(),
    khasra: String(input.khasra || '').trim(),
    project: String(input.project || '').trim(),
    developer: String(input.developer || '').trim(),
    coordinates,
    ...(propertyType ? { propertyType } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(purpose ? { purpose } : {})
  };
}

module.exports = { normalizePropertyPatch, normalizePropertyCreate, ALLOWED_FIELDS };
