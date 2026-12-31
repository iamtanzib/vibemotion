const test = require('node:test');
const assert = require('node:assert/strict');
const { servedAt } = require('../phone-link');

test('the phone link is the Tailscale address that serves this app, and no other', () => {
  const site = (proxy, route = '/') => ({ Handlers: { [route]: { Proxy: proxy } } });
  const status = { TCP: { 443: { HTTPS: true }, 8443: { HTTPS: true }, 80: { HTTP: true } }, Web: { 'mac.tail1.ts.net:443': site('http://127.0.0.1:4747'), 'mac.tail1.ts.net:8443': site('http://localhost:3000'), 'mac.tail1.ts.net:80': site('http://127.0.0.1:5000') } };
  assert.equal(servedAt(status, 4747), 'https://mac.tail1.ts.net');
  assert.equal(servedAt(status, '3000'), 'https://mac.tail1.ts.net:8443');
  assert.equal(servedAt(status, 5000), 'http://mac.tail1.ts.net');
  assert.equal(servedAt(status, 4848), null);
  assert.equal(servedAt({ Web: { 'mac.tail1.ts.net:443': site('http://127.0.0.1:4747', '/other') } }, 4747), null);
  assert.equal(servedAt({}, 4747), null);
});
