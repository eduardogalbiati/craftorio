// #598 The probe's guard: before running the tests, it stops and asks when they point to a database or a
// service that does not look like a test one (its address, its name, a production variable).
// Seam assumed: packages/engine/domains/probe/test-target-guard.js, checkTestTargets({ env }) →
// { safe: boolean, reasons: string[] } (each reason names the variable). Loaded inside each test (tests first).
const test = require('node:test');
const assert = require('node:assert/strict');

const guard = () => require('../../domains/probe/test-target-guard');
const check = (env) => guard().checkTestTargets({ env });

test('#598 guard: no database or service variable is safe', () => {
  const r = check({ PATH: '/usr/bin', HOME: '/home/x' });
  assert.equal(r.safe, true);
  assert.deepEqual(r.reasons, []);
});

test('#598 guard: a local test database is safe', () => {
  assert.equal(check({ DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/shop_test' }).safe, true);
  assert.equal(check({ REDIS_URL: 'redis://127.0.0.1:6379' }).safe, true);
});

test('#598 guard: a remote production-looking address stops, naming the variable', () => {
  const r = check({ DATABASE_URL: 'postgres://app:secret@db.prod.example.com:5432/shop' });
  assert.equal(r.safe, false);
  assert.ok(r.reasons.some((x) => x.includes('DATABASE_URL')), JSON.stringify(r.reasons));
  assert.equal(r.reasons.some((x) => x.includes('secret')), false, 'a reason never repeats the password');
});

test('#598 guard: a database named for production stops, even on the local machine', () => {
  const r = check({ MONGO_URL: 'mongodb://127.0.0.1:27017/shop_production' });
  assert.equal(r.safe, false);
  assert.ok(r.reasons.some((x) => x.includes('MONGO_URL')), JSON.stringify(r.reasons));
});

test('#598 guard: a production variable stops', () => {
  const r = check({ NODE_ENV: 'production' });
  assert.equal(r.safe, false);
  assert.ok(r.reasons.some((x) => x.includes('NODE_ENV')), JSON.stringify(r.reasons));
});
