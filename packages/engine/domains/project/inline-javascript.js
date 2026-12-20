// @ts-check
// Measure each executable inline script independently at its original HTML line.
// parse5 reads markup only. It never evaluates JS or loads external resources.
'use strict';

const { parse } = require('parse5');
const { measureSource } = require('@craftorio/shared/code-complexity');

const JS_TYPE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;

/** @param {import('parse5').DefaultTreeAdapterTypes.Element} node */
function isInline(node) {
  if (node.tagName !== 'script' || node.attrs.some((a) => a.name === 'src')) return false;
  const type = node.attrs.find((a) => a.name === 'type')?.value.trim();
  return !type || JS_TYPE.test(type);
}

// Do not descend into inert <template> contents. Retain the source order even
// in deeply nested documents, without recursive calls on the JS stack.
/** @param {string} html */
function* scripts(html) {
  /** @type {import('parse5').DefaultTreeAdapterTypes.Node[]} */
  const pending = [parse(html, { sourceCodeLocationInfo: true })];
  while (pending.length) {
    const node = pending.pop();
    if (!node || !('childNodes' in node)) continue;
    if ('tagName' in node && isInline(node) && node.sourceCodeLocation?.startTag) {
      const { startTag, endTag } = node.sourceCodeLocation;
      const code = html.slice(startTag.endOffset, endTag?.startOffset);
      if (code.trim()) yield { code, startLine: startTag.endLine, closed: !!endTag };
    }
    const children = node.childNodes;
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
  }
}

/**
 * @param {string} html
 * @param {string} file
 */
function measureInline(html, file) {
  const functions = [];
  let measured = false;
  let incomplete = false;
  for (const { code, startLine, closed } of scripts(html)) {
    if (!closed) {
      incomplete = true;
      continue;
    }
    try {
      for (const fn of measureSource(code, { file })) {
        functions.push({ ...fn, line: startLine + fn.line - 1 });
      }
      measured = true;
    } catch {
      // A malformed block must not hide valid siblings.
      incomplete = true;
    }
  }
  return { functions, measured, incomplete };
}

module.exports = { measureInline };
