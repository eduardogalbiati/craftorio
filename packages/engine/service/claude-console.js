// @ts-check
// Check Console login in the CLI's own account folder. Return no identity or authentication data.
const { execShim } = require('../domains/machine/shell');
const { resolveCommandAsync } = require('../engine/providers');
const { simulationOnly } = require('../engine/simulation');
const os = require('node:os');

function consoleSignedIn(status) {
  return status?.loggedIn === true && status.apiProvider === 'firstParty'
    && status.authMethod !== 'claude.ai' && !!status.authMethod && !status.subscriptionType;
}

async function consoleStatus(dir) {
  if (simulationOnly()) return { signedIn: false };
  const exe = await resolveCommandAsync('claude');
  if (!exe) return { signedIn: false };
  const env = { ...process.env, CLAUDE_CONFIG_DIR: dir };
  for (const key of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL']) delete env[key];
  return new Promise(resolve => {
    execShim(exe.file, ['auth', 'status', '--json'], { env, cwd: os.homedir(), windowsHide: true, timeout: 8000, maxBuffer: 65536 }, (err, out) => {
      let signedIn = false;
      try { signedIn = !err && consoleSignedIn(JSON.parse(out)); } catch { /* unavailable */ }
      resolve({ signedIn });
    });
  });
}

module.exports = { consoleStatus, consoleSignedIn };
