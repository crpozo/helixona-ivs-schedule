// Turns a live page into a privacy-safe outline: the tags, ids and classes stay, but every
// letter becomes "x" and every digit "9", so no patient information leaves the browser.
// Only column headings (<th>) and field labels (<label>) keep their wording.
// This function is serialised and run inside the page, so it must be self-contained.
export function redactDom() {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'SVG', 'NOSCRIPT', 'LINK', 'META', 'HEAD', 'TEMPLATE', 'IMG', 'CANVAS', 'VIDEO']);
  const KEEP_TEXT = new Set(['TH', 'LABEL']);
  const ATTRS = ['id', 'class', 'name', 'type', 'role', 'for', 'colspan', 'rowspan', 'data-testid'];
  const MASK_DIGITS = new Set(['id', 'name', 'for', 'data-testid']);
  const REPEATING = new Set(['TBODY', 'UL', 'OL', 'SELECT']);
  const MAX_REPEAT = 4;
  const mask = (s) => s.replace(/\p{L}/gu, 'x').replace(/\p{N}/gu, '9');
  const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const escAttr = (s) => escText(s).replace(/"/g, '&quot;');

  function walk(node, indent, keepText) {
    if (node.nodeType === 3) {
      const t = node.nodeValue.replace(/\s+/g, ' ').trim();
      return t ? `${indent}${escText(keepText ? t.replace(/\p{N}/gu, '9') : mask(t))}\n` : '';
    }
    if (node.nodeType !== 1 || SKIP.has(node.tagName.toUpperCase())) return '';
    const tag = node.tagName.toLowerCase();
    let attrs = '';
    for (const a of ATTRS) {
      const v = node.getAttribute(a);
      if (v) attrs += ` ${a}="${escAttr(MASK_DIGITS.has(a) ? v.replace(/\d/g, '9') : v)}"`;
    }
    const keep = keepText || KEEP_TEXT.has(node.tagName.toUpperCase());
    let kids = [...node.childNodes];
    let note = '';
    if (REPEATING.has(node.tagName.toUpperCase()) && node.children.length > MAX_REPEAT) {
      note = `${indent}  <!-- ${node.children.length - MAX_REPEAT} more similar items not shown -->\n`;
      kids = [...node.children].slice(0, MAX_REPEAT);
    }
    const inner = kids.map((k) => walk(k, indent + '  ', keep)).join('') + note;
    return inner ? `${indent}<${tag}${attrs}>\n${inner}${indent}</${tag}>\n` : `${indent}<${tag}${attrs}></${tag}>\n`;
  }
  return walk(document.body, '', false);
}
