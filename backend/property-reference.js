function findPropertyByReference(properties, reference) {
  const key=String(reference||'').trim();
  if(!key || !Array.isArray(properties)) return null;
  return properties.find(p=>p && (p.id===key || p.propertyId===key)) || null;
}

module.exports={findPropertyByReference};
