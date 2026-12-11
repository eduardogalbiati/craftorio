// @ts-check
// #598 The probe's guard: before it runs a project's tests, it looks at where they point. A database or a
// service variable whose host is not this machine (localhost, 127.0.0.1, ::1, *.test, *.local) or whose
// database is named for production, or a production environment variable (NODE_ENV, RAILS_ENV, APP_ENV, ENV),
// makes it stop and ask (the probe's guard gate). Each reason names the variable and only the host and the
// path of its address: never a password.
// Which variables: an address (a name ending in _URL, _URI, _HOST or _DSN, or PGHOST) is checked for its host and
// its database; a database name (_DB, _DATABASE, PGDATABASE) only for a production name; the rest (_USER, _PORT,
// _PASSWORD...) is not where the tests point.
// - checkTestTargets({ env }) → { safe, reasons }

'use strict';

const ADDRESS_NAME = /(_URL|_URI|_HOST|_DSN)$|^PGHOST$/i;
const DATABASE_NAME = /(_DB|_DATABASE)$|^(DATABASE|PGDATABASE)$/i;
const PRODUCTION_VARS = ['APP_ENV', 'ENV', 'NODE_ENV', 'RAILS_ENV'];
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\]|0\.0\.0\.0|[\w.-]+\.(test|local|localhost))$/i;
const PRODUCTION_NAME = /(^|[^a-z])prod(uction)?([^a-z]|$)/i;

/** host and path of a value (an address, or a bare host), never its user or password */
function where(value) {
  const v = String(value).trim();
  try {
    const u = new URL(v);
    if (u.hostname) return { host: u.hostname, path: u.pathname.replace(/^\//, '') };
  } catch { /* not an address */ }
  if (/^[\w.-]+(:\d+)?$/.test(v)) return { host: v.replace(/:\d+$/, ''), path: '' };
  return null;
}

/** @param {{ env?: Record<string, string | undefined> }} opts @returns {{ safe: boolean, reasons: string[] }} */
function checkTestTargets({ env = {} } = {}) {
  const reasons = [];
  for (const [name, raw] of Object.entries(env)) {
    if (raw == null || raw === '') continue;
    const upper = name.toUpperCase();
    if (PRODUCTION_VARS.includes(upper)) {
      if (/^prod(uction)?$/i.test(String(raw).trim())) reasons.push(`${name} is set to ${String(raw).trim()}: the tests would run as production.`);
      continue;
    }
    if (DATABASE_NAME.test(upper)) {
      const db = String(raw).trim();
      if (PRODUCTION_NAME.test(db)) reasons.push(`${name} names the database ${db}: it looks like a production one.`);
      continue;
    }
    if (!ADDRESS_NAME.test(upper)) continue;
    const at = where(raw);
    if (!at) continue;
    if (!LOCAL_HOST.test(at.host)) reasons.push(`${name} points to ${at.host}, not this machine: a database or service that does not look like a test one.`);
    else if (PRODUCTION_NAME.test(at.path)) reasons.push(`${name} names the database ${at.path} on ${at.host}: it looks like a production one.`);
  }
  return { safe: reasons.length === 0, reasons };
}

module.exports = {
  checkTestTargets,
};
