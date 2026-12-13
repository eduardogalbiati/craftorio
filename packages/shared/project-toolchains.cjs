// @ts-check
// Lockfile precedence and official install hints shared by import, dependency caching, and run diagnostics.
'use strict';

const LOCKFILES = [
  { lockfile: 'npm-shrinkwrap.json', manager: 'npm' },
  { lockfile: 'package-lock.json', manager: 'npm' },
  { lockfile: 'pnpm-lock.yaml', manager: 'pnpm' },
  { lockfile: 'yarn.lock', manager: 'yarn' },
  { lockfile: 'bun.lock', manager: 'bun' },
  { lockfile: 'bun.lockb', manager: 'bun' },
];

/** @param {(file: string) => boolean} has */
const lockfileOf = (has) => LOCKFILES.find(({ lockfile }) => has(lockfile));

/** @type {[string[], string][]} */
const INSTALL_HINTS = [
  [['go', 'gofmt'], 'https://go.dev/dl/'],
  [['cargo', 'rustc', 'rustup'], 'https://rustup.rs/'],
  [['java', 'javac'], 'https://adoptium.net/'],
  [['mvn'], 'https://maven.apache.org/install.html'],
  [['gradle'], 'https://gradle.org/install/'],
  [['php'], 'https://www.php.net/downloads'],
  [['composer'], 'https://getcomposer.org/download/'],
  [['python', 'python3', 'py', 'pip', 'pip3', 'pytest'], 'https://www.python.org/downloads/'],
  [['node', 'npm', 'npx'], 'https://nodejs.org/download/'],
  [['pnpm'], 'https://pnpm.io/installation'],
  [['yarn'], 'https://yarnpkg.com/getting-started/install'],
  [['bun'], 'https://bun.sh/docs/installation'],
  [['dotnet'], 'https://dotnet.microsoft.com/download'],
  [['ruby', 'bundle', 'bundler', 'rake', 'rspec'], 'https://www.ruby-lang.org/en/downloads/'],
];

/** @param {string} tool */
const installHint = (tool) => INSTALL_HINTS.find(([names]) => names.includes(tool))?.[1] || null;

module.exports = {
  installHint,
  LOCKFILES,
  lockfileOf,
};
