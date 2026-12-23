// Internals of the #1000 password patterns (packages/engine/engine/redact-baseline.js): what each keeps of its match,
// quoted values, a port that is no password, and the documents check (docs-push.js) that leaves both out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { redactBaseline } = require('../../engine/redact-baseline');
const { safeContentFindings } = require('../../engine/docs-push');
const { safeUrl } = require('../../engine/push-access');
const { scrub } = require('../../domains/evidence/findings');
const { withoutCredentials } = require('../../domains/project/projects');

test('#1000 a link keeps its user, host and path, also with an "@" in the password or no user', () => {
  assert.equal(redactBaseline('https://ana:pl@in@git.example.com/o/r.git'), 'https://ana:[REDACTED]@git.example.com/o/r.git');
  assert.equal(redactBaseline('redis://:plain@cache.example.com:6379/0'), 'redis://:[REDACTED]@cache.example.com:6379/0');
});

test('#1000 a port followed by a query with an address is no password', () => {
  const s = 'listening on http://localhost:3000?mail=ana@example.com';
  assert.equal(redactBaseline(s), s);
});

test('#1000 a quoted value is hidden whole, spaces included, and its quotes stay', () => {
  assert.equal(redactBaseline('{"user": "ana", "password": "two words", "port": 1}'), '{"user": "ana", "password": "[REDACTED]", "port": 1}');
  assert.equal(redactBaseline("db_password: 'two words' # local"), "db_password: '[REDACTED]' # local");
});

test('#1000 an empty quoted value stays as it is', () => {
  for (const s of ['{"password": "", "port": 1}', String.raw`{\"password\":\"\",\"port\":1}`]) assert.equal(redactBaseline(s), s);
});

test('#1000 a link whose user is an e-mail address has its password hidden', () => {
  assert.equal(redactBaseline('smtp://ana@corp.com:hunter2@smtp.corp.com:587'), 'smtp://ana@corp.com:[REDACTED]@smtp.corp.com:587');
});

test('#1000 the URL cleaners of the project record and of the push messages drop an e-mail user and its password', () => {
  const url = 'https://ana@corp.com:hunter2@git.example.com/o/r.git';
  assert.equal(withoutCredentials(url), 'https://git.example.com/o/r.git');
  assert.equal(safeUrl(`fatal: unable to access '${url}/'`), "fatal: unable to access 'https://git.example.com/o/r.git/'");
});

test('#1000 a value between escaped quotes is hidden, and the escaped quotes stay', () => {
  assert.equal(redactBaseline(String.raw`curl -d "{\"password\":\"hunter2\",\"port\":1}"`), String.raw`curl -d "{\"password\":\"[REDACTED]\",\"port\":1}"`);
  assert.equal(redactBaseline(String.raw`password: \"two words\"`), String.raw`password: \"[REDACTED]\"`);
});

test('#1000 a mention of "password:" between backticks or quotes stays as it is', () => {
  for (const s of [
    'Passwords after `password:` are now hidden',
    'the text after `password:`, or `token:`',
    'ends with `password:`',
    'the value after "password:" is hidden',
    "the value after 'password:'.",
    String.raw`"title": "after \"password:\" are hidden"`,
    String.raw`password:\nusername: ana`,
  ]) assert.equal(redactBaseline(s), s);
});

test('#1000 a value between backticks is hidden', () => {
  for (const s of ['password: `hunter2`', 'password:`hunter2`', '`password: hunter2`']) {
    assert.equal(redactBaseline(s).includes('hunter2'), false, s);
  }
});

test('#1000 a link whose password holds an apostrophe has it hidden whole; the host and path stay', () => {
  const out = redactBaseline("clone https://ana:pa'ss9word@git.example.com/o/r.git failed");
  assert.equal(out.includes("pa'ss"), false, out);
  assert.equal(out.includes('ss9word'), false, out);
  assert.ok(out.endsWith('@git.example.com/o/r.git failed'), out);
});

test('#1000 the value after a bold "**password:**" label is hidden', () => {
  const out = redactBaseline('login failed\n**password:** hunter2\nretry later');
  assert.equal(out.includes('hunter2'), false, out);
  assert.ok(out.startsWith('login failed\n**password:'), out);
  assert.ok(out.endsWith('\nretry later'), out);
});

test('#1000 an apostrophe in the link\'s user does not leave its password readable', () => {
  const out = redactBaseline("smtp://o'brien@corp.com:hunter2@smtp.corp.com:587");
  assert.equal(out.includes('hunter2'), false, out);
  assert.ok(out.endsWith('@smtp.corp.com:587'), out);
});

test('#1000 a quoted link followed by a quoted address keeps its host', () => {
  const out = redactBaseline("'redis://:hunter2@cache.example.com','ana@example.com'");
  assert.equal(out.includes('hunter2'), false, out);
  assert.ok(out.endsWith("@cache.example.com','ana@example.com'"), out);
});

test('#1000 the value after a label in any Markdown emphasis is hidden; a label with no value stays', () => {
  for (const label of ['**Password**:', '__password:__', '*password:*']) {
    const out = redactBaseline(`${label} hunter2`);
    assert.equal(out.includes('hunter2'), false, out);
    assert.ok(out.startsWith(label), out);
    const empty = `${label}\nusername: ana`;
    assert.equal(redactBaseline(empty), empty);
  }
});

test('#1000 a finding bundle holds neither a link password nor a "password:" value', () => {
  const out = JSON.stringify(scrub({ log: ['clone https://ana:hunter2@git.example.com/o/r.git', 'password: other9secret'] }));
  assert.equal(out.includes('hunter2'), false, out);
  assert.equal(out.includes('other9secret'), false, out);
  assert.ok(out.includes('git.example.com/o/r.git'), out);
});

test('#1000 the check of published documents does not block on an example link or "password: value"', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redact-1000-docs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  fs.writeFileSync(path.join(dir, 'setup.md'), 'Use postgres://user:password@localhost/app\npassword: <yours>\n');
  assert.deepEqual(safeContentFindings(dir, ['setup.md']), []);
});

/** Each [text, redacted text]. */
const assertRedacted = (cases) => {
  for (const [text, hidden] of cases) assert.equal(redactBaseline(text), hidden, text);
};

test('a value in escaped quotes is hidden up to the quote of its own level', () => {
  assertRedacted([
    [String.raw`{"log":"{\"password\":\"abc\\\\def\",\"port\":1}"}`, String.raw`{"log":"{\"password\":\"[REDACTED]\",\"port\":1}"}`],
    [String.raw`{"log":"{\"password\":\"abc\\\"def\",\"port\":1}"}`, String.raw`{"log":"{\"password\":\"[REDACTED]\",\"port\":1}"}`],
    // the password ends in a backslash
    [String.raw`{"password":"abc\\","port":1}`, '{"password":"[REDACTED]","port":1}'],
    [String.raw`{"log":"{\"password\":\"abc\\\\\",\"port\":1}"}`, String.raw`{"log":"{\"password\":\"[REDACTED]\",\"port\":1}"}`],
  ]);
  // the same password through one to four levels of JSON
  let text = JSON.stringify({ password: 'a"b\\c\'d\\', port: 1 });
  let hidden = JSON.stringify({ password: '[REDACTED]', port: 1 });
  for (let level = 1; level <= 4; level++) {
    assert.equal(redactBaseline(text), hidden);
    text = JSON.stringify({ log: text });
    hidden = JSON.stringify({ log: hidden });
  }
});

test('a value cut before its closing quote is hidden, and the string around it stays closed', () => {
  assertRedacted([
    [String.raw`{"password":"abc\"def`, '{"password":"[REDACTED]'],
    ['{"password":"abc\\\nnext line', '{"password":"[REDACTED]\nnext line'],
    [String.raw`{"log":"{\"password\":\"abc\\","port":1}`, String.raw`{"log":"{\"password\":\"[REDACTED]","port":1}`],
    [`{"log":"password: 'abc","port":1}`, `{"log":"password: '[REDACTED]","port":1}`],
    [`'{"password":"it's'`, `'{"password":"[REDACTED]'`],
  ]);
});

test('a value cut before its quote does not leave the next password readable', () => {
  const out = redactBaseline('password: "abc, "password": "two words"');
  assert.equal(/abc|two|words/.test(out), false, out);
});

test('a value in other quotes after a quoted "password:" is hidden', () => {
  const out = redactBaseline(`print('password:',"hunter2")`);
  assert.equal(out.includes('hunter2'), false, out);
});

test('a value without quotes ends at the quote that closes the string around it', () => {
  assertRedacted([
    ['{"log":"password: hunter2"}', '{"log":"password: [REDACTED]"}'],
    [`{"log":"password: can'tGuess42","port":1}`, '{"log":"password: [REDACTED]","port":1}'],
    [String.raw`{"log":"password: ab\"c\\d","port":1}`, '{"log":"password: [REDACTED]","port":1}'],
    ["'password: hunter2'", "'password: [REDACTED]'"],
    ["'password: can'tGuess42'", "'password: [REDACTED]'"],
    ["{'log':'password: hunter2','port':1}", "{'log':'password: [REDACTED]','port':1}"],
    ["b'password: hunter2'", "b'password: [REDACTED]'"],
  ]);
});

test('a quote with no string around the value is part of it', () => {
  assertRedacted([
    ["password: ab',cd next", 'password: [REDACTED] next'],
    ['say "hi" password: ab"}cd next', 'say "hi" password: [REDACTED] next'],
    ["don't share password: ab',cd next", "don't share password: [REDACTED] next"],
  ]);
});

test('an apostrophe inside single quotes does not end the value', () => {
  assertRedacted([
    ["password: 'can't say' # local", "password: '[REDACTED]' # local"],
    ["password: 'can''t say' # local", "password: '[REDACTED]' # local"],
    [String.raw`password: 'can\'t say' # local`, "password: '[REDACTED]' # local"],
  ]);
});

test('an escaped line break after a value is hidden with it, and the next password too', () => {
  assertRedacted([
    [String.raw`{"log":"password: abc\nretry later"}`, '{"log":"password: [REDACTED] later"}'],
    [String.raw`{"log":"password: abc\npassword: def"}`, '{"log":"password: [REDACTED]password: [REDACTED]"}'],
  ]);
});

test('an unbalanced quote earlier in the line does not leave a quoted value readable', () => {
  assertRedacted([['5" disk, "password": "$two words"', '5" disk, "password": "[REDACTED]"']]);
});

test('a name with no value at the end of a string, and a JSON value without quotes, leave what follows', () => {
  assertRedacted([
    ['{"log":"password: ","port":1}', '{"log":"password: ","port":1}'],
    ['{"log":"password:"}', '{"log":"password:"}'],
    ['{"password":null,"port":1}', '{"password":[REDACTED],"port":1}'],
  ]);
});

/** Each [text, redacted text], as it is and inside one to three levels of JSON. */
const assertRedactedInJson = (cases) => {
  for (let [text, hidden] of cases) {
    for (let level = 0; level <= 3; level++) {
      assert.equal(redactBaseline(text), hidden, text);
      text = JSON.stringify({ log: text, port: 1 });
      hidden = JSON.stringify({ log: hidden, port: 1 });
    }
  }
};

test('the value of a variable is hidden whole, and its name, its quotes and what follows stay', () => {
  assertRedactedInJson([
    ["export A_TOKEN='x y' && ls", "export A_TOKEN='[REDACTED]' && ls"],
    ['env KEY="a" OTHER=b', 'env KEY="[REDACTED]" OTHER=b'],
    ['docker run -e "DB_PASSWORD=ab c" image', 'docker run -e "DB_PASSWORD=[REDACTED]" image'],
    ['cmd "NPM_TOKEN=abc" next', 'cmd "NPM_TOKEN=[REDACTED]" next'],
    ['["NPM_TOKEN=abc","x"]', '["NPM_TOKEN=[REDACTED]","x"]'],
    [String.raw`env A_TOKEN="a\"b c\\d e" next`, 'env A_TOKEN="[REDACTED]" next'],
    [String.raw`env A_TOKEN=ab"c\d'e next`, 'env A_TOKEN=[REDACTED] next'],
    [String.raw`env A_TOKEN=two\ words next`, 'env A_TOKEN=[REDACTED] next'],
    [String.raw`env A_TOKEN='can'\''t say'\''!x' next`, "env A_TOKEN='[REDACTED]' next"],
    ['env A_KEY=ab/xKEY== next', 'env A_KEY=[REDACTED] next'], // no name inside a base64 value
  ]);
  assertRedacted([['A_TOKEN="x y"\nHOST=h\nB_KEY=\'z\'\n', 'A_TOKEN="[REDACTED]"\nHOST=h\nB_KEY=\'[REDACTED]\'\n']]);
});

test('a variable with no value stays as it is', () => {
  const same = ['env A_TOKEN="" next', "env A_TOKEN='' B=c", 'the "NPM_TOKEN=" variable', '["A_TOKEN=","x"]', '["A_TOKEN=", "x"]', 'env A_TOKEN= next'];
  assertRedactedInJson(same.map((s) => [s, s]));
});

test('a value next to another name to hide leaves neither value readable', () => {
  assertRedacted([
    [String.raw`{"log":"set A_KEY=ab\nB_TOKEN=\"x y\"\nC=1"}`, String.raw`{"log":"set A_KEY=[REDACTED]\nB_TOKEN=\"[REDACTED]\"\nC=1"}`],
    [String.raw`{"log":"set A_KEY=ab\npassword: two"}`, '{"log":"set A_KEY=[REDACTED]password: [REDACTED]"}'],
    ['A_KEY=ab","password":"x y"}', 'A_KEY=[REDACTED]password":"[REDACTED]"}'],
    ['A_KEY="password":abc', 'A_KEY="password":[REDACTED]'],
    [String.raw`Bearer abcdefgh\npassword: two`, String.raw`Bearer [REDACTED]\npassword: [REDACTED]`],
    [String.raw`Bearer abcdefgh\nA_KEY="x y"`, String.raw`Bearer [REDACTED]\nA_KEY="[REDACTED]"`],
    ["Bearer abc'Bearer abcdefgh12", "Bearer abc'Bearer [REDACTED]"],
  ]);
});

test('hiding wins when a text can be read two ways', () => {
  assertRedacted([
    // the rest of a command, or a value with spaces
    ['{"cmd":"NPM_TOKEN=abc npm publish","port":1}', '{"cmd":"NPM_TOKEN=[REDACTED]","port":1}'],
    // a line break, or a backslash in the value
    [String.raw`{"log":"set A_KEY=ab\nHOST=h\nPORT=1 end"}`, '{"log":"set A_KEY=[REDACTED] end"}'],
    [String.raw`{"log":"Bearer abcdefgh12\nHost: x"}`, '{"log":"Bearer [REDACTED] x"}'],
    [String.raw`{"log":"http://localhost:3000\nana@example.com"}`, '{"log":"http://localhost:[REDACTED]@example.com"}'],
  ]);
});

test('a bearer token is hidden whole, and the closing quote and what follows stay', () => {
  assertRedactedInJson([
    ["curl -H 'Authorization: Bearer abcdefgh12' https://x", "curl -H 'Authorization: Bearer [REDACTED]' https://x"],
    ['curl -H "Authorization: Bearer abcdefgh12" https://x', 'curl -H "Authorization: Bearer [REDACTED]" https://x'],
    [String.raw`curl -H 'Authorization: Bearer ab\cdefgh12' https://x`, "curl -H 'Authorization: Bearer [REDACTED]' https://x"],
    ["['Bearer abcdefgh12','x']", "['Bearer [REDACTED]','x']"],
    ["Bearer ab'cdefgh12 next", 'Bearer [REDACTED] next'],
    ["the Bearer client's name, 'Bearer tokens', next", "the Bearer client's name, 'Bearer tokens', next"],
  ]);
});

test('a link password with a backslash or a quote is hidden whole; the user, the host and the path stay', () => {
  assertRedactedInJson([
    [String.raw`https://a:b\c@one.example.com/x https://d:e"'f@two.example.com/y`, 'https://a:[REDACTED]@one.example.com/x https://d:[REDACTED]@two.example.com/y'],
    ['["https://ana:ab"cd@git.example.com","a@b.c"]', '["https://ana:[REDACTED]@git.example.com","a@b.c"]'],
    ['["http://localhost:3000","a@b.c"]', '["http://localhost:3000","a@b.c"]'],
    ['<a href="http://host:port">a@b.c</a>', '<a href="http://host:port">a@b.c</a>'],
    ['http://localhost:3000?mail=a@b.c', 'http://localhost:3000?mail=a@b.c'],
  ]);
});

test('200,000 characters made to be slow take no more than a moment', () => {
  const fill = (part) => part.repeat(Math.ceil(200000 / part.length));
  for (const text of [
    'password: ' + fill("'"),
    'password: "' + fill('\\'),
    'password: "' + fill('\\"'),
    'password: "' + fill('a"'),
    fill('\\'),
    fill('password:'),
    fill('password: "x\' '),
    fill('\\"password\\":\\"x'),
    fill('"a\'b ') + 'password: x',
    fill('KEY'),
    fill('A_KEY="x\' '),
    fill('A_KEY=\\'),
    'A_KEY="' + fill('a"'),
    "A_KEY='" + fill("'\\''a"),
    'A_KEY=' + fill('\\') + '"',
    fill('Bearer a\\'),
    "Bearer abcdefgh'" + fill('KEY'),
    'Bearer abcdefgh' + fill("'a"),
    'Bearer abcdefgh' + fill('\\') + '"',
    fill('://a:"'),
    '://a:' + fill("'b"),
    '://a:' + fill('"'),
    '://a:' + fill('\\') + '"',
  ]) {
    const start = performance.now();
    redactBaseline(text);
    const ms = performance.now() - start;
    assert.ok(ms < 2000, `${Math.round(ms)} ms: ${text.slice(0, 40)}`); // a quadratic scan takes far longer
  }
});
