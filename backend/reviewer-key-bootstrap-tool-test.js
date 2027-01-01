'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'narmada-x-reviewer-keygen-offline.html'), 'utf8');

assert(html.includes("generateKey({name:'Ed25519'}"));
assert(html.includes("name:'PBKDF2', salt, iterations:310000, hash:'SHA-256'"));
assert(html.includes("name:'AES-GCM', length:256"));
assert(html.includes("privateBytes.fill(0)"));
assert(html.includes("connect-src 'none'"));
assert(!/<script[^>]+src=/i.test(html));
assert(!/https?:\/\//i.test(html));
assert(!/\b(fetch|XMLHttpRequest|WebSocket)\s*\(/.test(html));
assert(!/console\.log\([^)]*private/i.test(html));
console.log('Offline reviewer key generator safety checks: PASS');
