// @ts-check
// The text of one question to the Oracle's chat and its pasted images (#171, #183): split from oracle.js, which
// re-exports them. questionText(text, screen, attachments, context) builds the prompt; decodeImages(images)
// checks and decodes pasted screenshots against ATTACHMENT_LIMITS and IMAGE_TYPES.

'use strict';

// pasted screenshots (#171): per image and per message
const ATTACHMENT_LIMITS = Object.freeze({ maxBytes: 5 * 1048576, maxCount: 4 });
/** @type {Readonly<Record<string, string>>} */
const IMAGE_TYPES = Object.freeze({ 'image/gif': 'gif', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' });
// #183: what a question is about (a gate's context) is capped: the Oracle reads the rest with its tools
const CONTEXT_MAX = 12000;

/** The text sent for one question: the screen first, then the pasted images, then what the question
 * is about (#183: a gate's context, { label, text }), then the question.
 * @param {string} text @param {any} screen @param {string[]} [attachments]
 * @param {{ label?: string, text?: string } | null} [context] */
function questionText(text, screen, attachments = [], context = null) {
  const s = String(screen || '').trim();
  const a = attachments.length ? `[Attachments] ${attachments.join(', ')} (pasted images: read each with view_attachment)` : '';
  const c = context?.text ? `[Context] ${context.label || ''}\n${String(context.text).slice(0, CONTEXT_MAX)}` : '';
  return [s && `[Screen] ${s}`, a, c, text].filter(Boolean).join('\n\n');
}

/**
 * Pasted images ({ dataUrl } or { type, data } in base64) → [{ ext, buf }]. Throws past
 * ATTACHMENT_LIMITS (count, bytes per image) or for a type that is not an image the model reads.
 * @param {any} images
 */
function decodeImages(images) {
  const list = Array.isArray(images) ? images : [];
  const { maxCount, maxBytes } = ATTACHMENT_LIMITS;
  if (list.length > maxCount) throw new Error(`At most ${maxCount} images per message.`);
  return list.map((img) => {
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(img?.dataUrl || ''));
    const type = m ? m[1] : String(img?.type || '');
    const ext = IMAGE_TYPES[type];
    if (!ext) throw new Error(`Only PNG, JPEG, GIF or WebP images can be pasted (got ${type || 'an unknown type'}).`);
    const buf = Buffer.from(m ? m[2] : String(img?.data || ''), 'base64');
    if (!buf.length) throw new Error('A pasted image is empty.');
    if (buf.length > maxBytes) throw new Error(`A pasted image is over ${maxBytes / 1048576} MB.`);
    return { ext, buf };
  });
}

module.exports = {
  ATTACHMENT_LIMITS,
  decodeImages,
  IMAGE_TYPES,
  questionText,
};
