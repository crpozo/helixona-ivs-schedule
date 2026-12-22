// Makes a PDF of an eCW note that is already on screen. eCW's own Print button is never used:
// the text is copied out and laid out in a separate, offline browser window.

/** Runs inside the eCW page: the visible part of the note, with basic formatting and nothing active. */
export function copyVisibleNote(root) {
  const KEEP = ['font-weight', 'font-style', 'text-align', 'text-decoration-line', 'white-space', 'display'];
  const DROP = new Set(['SCRIPT', 'STYLE', 'LINK', 'IFRAME', 'OBJECT', 'EMBED', 'BUTTON', 'IMG', 'SVG', 'CANVAS', 'NOSCRIPT', 'TEMPLATE']);
  const copy = (node) => {
    if (node.nodeType === 3) return document.createTextNode(node.nodeValue);
    if (node.nodeType !== 1 || DROP.has(node.tagName.toUpperCase())) return null;
    const cs = getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName)) {
      if (/^(checkbox|radio)$/.test(node.type)) return document.createTextNode(node.checked ? '[x] ' : '[ ] ');
      if (node.type === 'hidden') return null;
      return document.createTextNode(node.tagName === 'SELECT' ? node.selectedOptions[0]?.text ?? '' : node.value);
    }
    const el = document.createElement(/^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|BR|HR|UL|OL|LI|P|H[1-6]|B|STRONG|I|EM|U)$/.test(node.tagName) ? node.tagName : cs.display.startsWith('inline') ? 'span' : 'div');
    for (const a of ['colspan', 'rowspan']) if (node.hasAttribute(a)) el.setAttribute(a, node.getAttribute(a));
    el.setAttribute('style', KEEP.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'));
    for (const child of node.childNodes) { const c = copy(child); if (c) el.append(c); }
    return el;
  };
  return copy(root)?.outerHTML ?? '';
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The text of one IV order, with its labels in bold. */
export const orderHtml = (text) => String(text).split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => `<p style="margin:0 0 6px">${esc(l).replace(/^([^:]{2,40}:)/, '<b>$1</b>')}</p>`).join('');

/** Turns copied notes into PDFs. `close()` it when done. */
export async function pdfMaker(browser) {
  const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
  const page = await context.newPage();
  return {
    async make(noteHtml, { visitDate, capturedAt, part = 'note' }) {
      await page.setContent(`<!doctype html><meta charset="utf-8"><title>eCW note</title>
<style>body{font:11pt/1.45 Arial,Helvetica,sans-serif;color:#000;margin:0}table{border-collapse:collapse;max-width:100%}td,th{vertical-align:top;padding:1px 6px 1px 0;text-align:left}
.src{border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:12px;font-size:9pt}*{overflow-wrap:anywhere}</style>
<div class="src"><b>Copy of the eCW ${esc(part)}</b> for the visit of ${esc(visitDate)}, saved ${esc(capturedAt)}. For checking only; the record is in eCW.</div>${noteHtml}`);
      return page.pdf({ format: 'Letter', margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' } });
    },
    close: () => context.close(),
  };
}
