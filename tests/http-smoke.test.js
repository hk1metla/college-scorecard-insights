const test = require('node:test');
const assert = require('node:assert/strict');
const base = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

test('demo pages render', async () => {
  for (const route of ['/', '/rq1?state=CA', '/rq2?cip=1101&cred=3', '/rq3?cip=1101&cred=3',
    '/rq4?state=CA&cip=1101&cred=3', '/audit', '/visuals', '/health']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 200, route);
    if (route === '/') assert.match(await response.text(), /Synthetic demo data/);
  }
});
test('strict and lenient rankings treat suppression differently', async () => {
  const strict = await (await fetch(base + '/rq1?state=CA')).text();
  const lenient = await (await fetch(base + '/rq1?state=CA&mode=lenient')).text();
  assert.match(strict, /Example Public University/);
  assert.doesNotMatch(strict, /Example Career College/);
  assert.match(lenient, /Example Career College/);
});
test('CSV export and invalid inputs', async () => {
  const csv = await fetch(base + '/download-csv?type=rq1&state=CA');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  for (const route of ['/rq1?state=invalid', '/rq2?cip=bad&cred=3', '/rq2?limit=999']) {
    assert.equal((await fetch(base + route)).status, 400, route);
  }
});
