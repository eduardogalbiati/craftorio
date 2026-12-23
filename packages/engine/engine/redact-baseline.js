// Baseline redaction of run recordings (#475, SEC-10): the secrets the Recorder (packages/engine/engine/recorder.js)
// removes from every recorded string before the workflow's own `observability.capture.redact`
// rules, so a workflow that declares nothing still records no well-known secret. Also redacts the
// `env` values of a spawn's `--mcp-config` JSON (`redactMcpConfig`) and the output of a
// environment dump tool call (`isEnvDump`, `redactEnvDump`). The one list of token shapes:
// packages/engine/domains/evidence/findings.js scrubs finding bundles with `redactBaseline` too.
// #1000: also a password inside a link (`https://user:<password>@host/path`) and the value after `password:`;
// text that only mentions the word stays. docs-push.js leaves these two out of its check of documents.

'use strict';

const REDACTED = '[REDACTED]';

// The name before a password, up to its value. A quote or backtick that closes a mention (`password:` in prose) starts
// no value, nor does the Markdown emphasis that closes a label (`**password:** <value>`, `**password**: <value>`) or an
// escaped line break right after the name (`password:\n` inside a string)
const PASSWORD_LABEL = /(password(?:[*_]{1,3}:|\\*["']:|:(?:[*_]{1,3}(?=[\s"'\\]|$)|(?![*_]{1,3}(?:[\s"'\\]|$)))(?!\\*["'][.,;:)]*(?:\s|$)))(?![ \t]*`[.,;:)]*(?:\s|$))(?!\\+[nr])[ \t]*)/gi;

// The name before a variable's value (group 1, with the escaped line break before it), the quote right before the name
// (group 2: `-e "A_TOKEN=x y"`) and the value up to its first quote or backslash, where no other name is looked for (a
// base64 value may end in `KEY=`). `password:` is matched with no group: a value ends before it, so that password-value finds it
const ENV_LABEL = /((?:(?<!\\)\\+[nrt]|(?<=(\\*["'])?)\b)(?=\w+=)\w*(?:KEY|TOKEN|SECRET|PASSWORD)\w*=)[^\s"'\\]*|(?:[Pp]assword|PASSWORD)[*_]{0,3}(?:\\*["'])?:/g;

// `"password":null,"port":1`: a JSON value that needs no quotes, with the next name after it
const JSON_LITERAL = /^(?:null|true|false|\d+)(?=,\\*["'])/;
// A quote that closes nothing: before a letter (`can't`, `can''t`), or one of a shell's `'\''` inside a value
const APOSTROPHE = /(["'])\1?[\p{L}\p{N}]|(?:'\\+'|(?<='\\+)'|(?<='\\+'))'(?![\s;|&)]|$)/uy;

/**
 * The quotes of s[from, to). `depth`: how many strings escape it (`"` 0, `\"` 1, `\\\"` 2). Each level doubles the
 * backslashes and adds one, so the depth is the number of 1 bits that end their count, and the rest are text
 * (`\\"` is a backslash, then a quote of depth 0). `start`: where the quote begins, its own backslashes included.
 */
function* quotesIn(s, from, to) {
  for (let at = from; at < to; at++) {
    const mark = s[at];
    if (mark !== '"' && mark !== "'") continue;
    let run = at;
    while (run > from && s[run - 1] === '\\') run--;
    let depth = 0;
    for (let n = at - run; n & 1; n >>= 1) depth++;
    yield { at, mark, depth, run, start: at - (2 ** depth - 1) };
  }
}

/**
 * The index in `open` of the string this quote closes, -1 for none. A quote also closes the deeper strings, cut before
 * their own quote.
 */
function closedBy(s, { at, mark, depth }, open) {
  APOSTROPHE.lastIndex = at;
  if (APOSTROPHE.test(s)) return -1;
  return open.findIndex((o) => o.mark === mark && o.depth >= depth);
}

/** The strings still open at `to`, given those open at `from`; a line break closes them all. */
function openAt(s, from, to, open) {
  const text = s.slice(from, to);
  const line = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1;
  let now = line ? [] : open;
  for (const q of quotesIn(s, from + line, to)) {
    const closed = closedBy(s, q, now);
    if (closed >= 0) now = now.slice(0, closed);
    // an apostrophe after a letter opens nothing, but `b'…'` and `\n'…'` do; one entry per kind keeps the list short
    else if ((q.mark === '"' || /(?:^|[^\p{L}\p{N}])[bfnrtu]?$/iu.test(s.slice(Math.max(0, q.run - 2), q.run)))
      && !now.some((o) => o.mark === q.mark && o.depth === q.depth)) now = [...now, q];
  }
  return now;
}

/** Where a value opened by the quote `own` ends: its closing quote, that of a string around it, or the line's end. */
function quotedEnd(s, from, lineEnd, own, open) {
  let end = lineEnd;
  for (const q of quotesIn(s, from, lineEnd)) {
    if (closedBy(s, q, [...open, own]) < 0) continue;
    if (q.mark === own.mark || q.mark === '"') return q.start;
    end = q.start; // an apostrophe may be part of the value: the last one counts, and only when no quote closes it
  }
  return end;
}

/** Where a value without quotes ends: what `space` matches, or the quote that closes a string around it. */
function bareEnd(s, from, limit, open, space) {
  const length = s.slice(from, limit).search(space);
  const end = length < 0 ? limit : from + length;
  for (const q of quotesIn(s, from, end)) if (closedBy(s, q, open) >= 0) return q.start;
  return end;
}

/** The string with the value after each name redacted, in one pass: a value is read once and skipped. */
function redactValues(s, names) {
  const env = names === ENV_LABEL;
  const labels = [...s.matchAll(names)];
  let out = '';
  let done = 0; // s[0, done) is in `out`
  let open = []; // the strings open at `done`
  let lineEnd = -1;
  labels.forEach((label, i) => {
    const [, name, before] = label;
    if (!name || label.index < done) return; // no name of this rule, or inside a value already hidden
    let from = label.index + name.length;
    open = openAt(s, done, from, open);
    out += s.slice(done, from);
    done = from;
    if (lineEnd < from) {
      const rest = s.slice(from).search(/[\r\n]/);
      lineEnd = rest < 0 ? s.length : from + rest;
    }
    const quote = /^\\*["']/.exec(s.slice(from, lineEnd));
    const quotedName = /["']:/.test(name);
    const literal = quotedName && JSON_LITERAL.exec(s.slice(from, lineEnd));
    let end;
    if (literal) {
      end = from + literal[0].length;
    } else if (quote || before) {
      const [own] = quote ? quotesIn(s, from, from + quote[0].length) : quotesIn(s, label.index - before.length, label.index);
      // `{"log":"password: "}`, `"password: ","port":1`: the quote closes the string around the name, there is no value
      const after = s.slice(own.at + 1, own.at + 3);
      if (quote && !quotedName && closedBy(s, own, open) >= 0 && (/^[)\]}]/.test(after) || after === `,${own.mark}` || after === ',\\'
        || (env && /^[.,;:]?(?:\s|$)/.test(after)))) return;
      if (quote) from = own.at + 1;
      end = quotedEnd(s, from, lineEnd, own, open);
      // a value cut before its quote may seem to end inside the next name: end before it, so that its value is hidden too
      let next = i + 1;
      while (next < labels.length && labels[next].index + labels[next][0].length <= end) next++;
      if (next < labels.length) end = Math.min(end, labels[next].index);
      open = [...open, own];
    } else {
      // up to the next label at most, so that its own value is hidden too
      end = bareEnd(s, from, Math.min(lineEnd, labels[i + 1]?.index ?? lineEnd), open, env ? /(?<!\\)\s/ : /\s/);
    }
    out += s.slice(done, from) + (end > from ? REDACTED : '');
    done = end;
  });
  return out + s.slice(done);
}

// One pattern per line: what it matches, and what of the match it keeps (the name, the header);
// `redact` instead of `replace`: a function of the whole string
const BASELINE = [
  // PEM private key blocks, whole; a block cut before its END line (outputs are cut at 4,000 chars) to the end.
  // One [REDACTED] per line of the block, its line breaks kept: every line after it keeps its number (#256)
  { name: 'pem', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, replace: (m) => m.replace(/[^\r\n]+/g, REDACTED) },
  // `Authorization: Bearer <token>`: the scheme stays. A backslash is part of the token unless a quote follows it, an
  // apostrophe unless what follows can only come after a closing quote; neither is when the next value to hide has its
  // name right after it (`\npassword: …`), nor in a possessive (`Bearer client's`)
  { name: 'bearer', re: /\b(Bearer\s+)(?!\w{1,7}'s\b)(?:[^\s"'\\]|(?:\\+(?!["'\\])|\\*'+(?![\s"'\\`,;:)\]}|&<>]|$))(?![^\s"'\\]*(?:password[*_]{0,3}(?:\\*["'])?:|=(?<=(?:KEY|TOKEN|SECRET|PASSWORD)\w*=)|Bearer\s))){8,}/gi, replace: `$1${REDACTED}` },
  // `AWS_SECRET_ACCESS_KEY=…`, `NPM_TOKEN=…`: the variable name and the quotes stay
  { name: 'env-pair', re: ENV_LABEL, redact: (s) => redactValues(s, ENV_LABEL) },
  // GitHub fine-grained tokens
  { name: 'github-pat', re: /\bgithub_pat_[A-Za-z0-9_]+/g, replace: REDACTED },
  // GitHub classic tokens (ghp_, gho_, ghu_, ghs_, ghr_)
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{8,}/g, replace: REDACTED },
  // GitLab personal access tokens
  { name: 'gitlab-pat', re: /\bglpat-[A-Za-z0-9_-]{8,}/g, replace: REDACTED },
  // OpenAI / Anthropic style API keys
  { name: 'sk-key', re: /\bsk-[A-Za-z0-9_-]{8,}/g, replace: REDACTED },
  // Slack tokens
  { name: 'slack', re: /\bxox[abprs]-[A-Za-z0-9-]+/g, replace: REDACTED },
  // `https://user:<password>@host/path`: the user, the host and the path stay. Up to the last `@` before the path (a
  // password may hold one; the user may be an e-mail); a port before a query (`localhost:3000?mail=a@b.c`) is no password.
  // User and password may hold an apostrophe; one before punctuation (`'redis://:pw@host','a@b.c'`) closes the link,
  // unless no `@` comes before it. The password may also hold a backslash, and a quote not followed by such punctuation
  { name: 'link-password', re: /(:\/\/[^\s/:"\\]*:)(?!\d+(?:[?#]|'[,;:)\]}]))(?:(?:[^\s/"'\\]|'(?![,;:)\]}])|\\+(?!["'\\])|(?:\\*"|\\+')(?=(?:\\*["']){0,3}[^\s,;:)\]}>"'\\]))+|[^\s/"\\]+)@/g, replace: `$1${REDACTED}@` },
  // `password: <value>`, `"password": "<value>"`, also with escaped quotes (`\"`): the name and the quotes stay. The
  // pattern finds the name; redactValues finds where its value ends
  { name: 'password-value', re: PASSWORD_LABEL, redact: (s) => redactValues(s, PASSWORD_LABEL) },
];

/** The string with every baseline pattern redacted. */
function redactBaseline(s) {
  return BASELINE.reduce((acc, { re, replace, redact }) => (redact ? redact(acc) : acc.replace(re, replace)), s);
}

/**
 * A spawn's argv with the `env` values of the JSON after `--mcp-config` replaced (the names stay);
 * an argument that is not JSON is redacted whole.
 */
function redactMcpConfig(args) {
  if (!Array.isArray(args)) return args;
  return args.map((a, i) => {
    if (i === 0 || args[i - 1] !== '--mcp-config' || typeof a !== 'string') return a;
    let cfg;
    try { cfg = JSON.parse(a); } catch { return a.trim().startsWith('{') ? REDACTED : a; } // a file path stays
    for (const srv of Object.values(cfg?.mcpServers || {})) {
      if (srv && srv.env && typeof srv.env === 'object') srv.env = Object.fromEntries(Object.keys(srv.env).map((k) => [k, REDACTED]));
    }
    return JSON.stringify(cfg);
  });
}

// A command segment that prints the environment: `printenv [NAME]`, `env`, `set`, `export -p`
// (bash), `Get-ChildItem Env:` / `gci env:` / `ls env:` / `dir env:` (PowerShell)
const ENV_DUMP = /^(?:printenv(?:\s+[A-Za-z_][A-Za-z0-9_]*)*|env|set|export\s+-p|(?:get-childitem|gci|ls|dir)\s+env:\S*|\$env:\S*)$/i;

/** True when any segment of a shell command (split at `|`, `;`, `&`, `>`) dumps the environment. */
function isEnvDump(command) {
  return String(command || '').split(/[|;&>\n]/).some((seg) => ENV_DUMP.test(seg.trim()));
}

/**
 * The output of an environment dump: the variable names only (`NAME=`, `declare -x NAME=`); any
 * other line (a bare value of `printenv NAME`, a PowerShell table row) is redacted whole.
 */
function redactEnvDump(output) {
  if (typeof output !== 'string') return REDACTED;
  return output.split('\n').map((l) => {
    const m = /^((?:declare -x |export )?[A-Za-z_][A-Za-z0-9_]*)=/.exec(l);
    if (m) return `${m[1]}=${REDACTED}`;
    return l.trim() ? REDACTED : l;
  }).join('\n');
}

module.exports = {
  BASELINE,
  isEnvDump,
  redactBaseline,
  redactEnvDump,
  redactMcpConfig,
};
