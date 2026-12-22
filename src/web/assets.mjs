export const CSS = `
:root{--ink:#16202a;--muted:#5d6b78;--line:#d9e0e6;--bg:#f5f7f9;--card:#fff;--brand:#0b6e6e;
--ok:#1f7a45;--warn:#9a5b00;--bad:#b3261e;--okbg:#e4f4ea;--warnbg:#fff1d6;--badbg:#fde5e3;--idle:#eceff2}
*{box-sizing:border-box}
body{margin:0;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--brand)}
header.top{background:var(--brand);color:#fff;display:flex;gap:24px;align-items:center;padding:10px 24px;flex-wrap:wrap}
header.top h1{font-size:18px;margin:0;font-weight:650}
header.top nav{display:flex;gap:4px;flex:1}
header.top nav a{color:#fff;text-decoration:none;padding:6px 12px;border-radius:6px;opacity:.85}
header.top nav a.on,header.top nav a:hover{background:rgba(255,255,255,.18);opacity:1}
header.top .who{font-size:13px;opacity:.9}
header.top .who a{color:#fff}
main{max-width:1280px;margin:0 auto;padding:20px 24px 60px}
h2{font-size:22px;margin:0}
.bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
.bar .grow{flex:1}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.pad{padding:16px}
table{border-collapse:collapse;width:100%}
th,td{padding:8px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);background:#fafbfc;white-space:nowrap}
tr.first td{border-top:2px solid var(--line)}
td.patient{font-weight:600;white-space:nowrap}
td.num{white-space:nowrap}
.tag{display:inline-block;padding:1px 9px;border-radius:99px;font-size:12.5px;font-weight:600;white-space:nowrap}
.tag.active{background:var(--okbg);color:var(--ok)}
.tag.expiring{background:var(--warnbg);color:var(--warn)}
.tag.expired,.tag.none{background:var(--badbg);color:var(--bad)}
.tag.completed,.tag.pending{background:var(--idle);color:var(--muted)}
td.exp.expired{color:var(--bad);font-weight:700}
.btn,button{font:inherit;border:1px solid var(--line);background:#fff;color:var(--ink);padding:6px 12px;border-radius:7px;cursor:pointer;text-decoration:none;display:inline-block}
.btn.primary,button.primary{background:var(--brand);border-color:var(--brand);color:#fff}
button.link{border:0;background:none;padding:0;color:var(--brand);text-decoration:underline}
button.link.danger{color:var(--bad)}
form.inline{display:inline}
input,select,textarea{font:inherit;padding:6px 9px;border:1px solid #b9c3cc;border-radius:7px;background:#fff;color:var(--ink);max-width:100%}
label{display:block;font-size:13px;color:var(--muted);margin-bottom:3px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.grid .wide{grid-column:1/-1}
.grid input,.grid select,.grid textarea{width:100%}
.note{padding:10px 14px;border-radius:8px;margin-bottom:16px;border:1px solid}
.note.bad{background:var(--badbg);border-color:#f0b4af;color:#7c1a14}
.note.warn{background:var(--warnbg);border-color:#ecd096;color:#6a4000}
.muted{color:var(--muted)}
.small{font-size:13px}
.empty{padding:28px;text-align:center;color:var(--muted)}
.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;align-items:start}
.col h3{margin:0;padding:10px 14px;background:#fafbfc;border-bottom:1px solid var(--line);font-size:16px}
.appt{padding:10px 14px;border-bottom:1px solid var(--line)}
.appt:last-child{border-bottom:0}
.appt .time{font-weight:700}
.appt .name{font-size:16px;font-weight:600}
.appt .warnline{color:var(--bad);font-weight:700}
.appt.given{background:#f6faf7}
.appt .acts{margin-top:4px;display:flex;gap:12px;font-size:13px}
footer{margin-top:24px;font-size:13px;color:var(--muted)}
.print-only{display:none}
@media (max-width:800px){.cols{grid-template-columns:1fr}}
@media print{
 @page{margin:12mm}
 body{background:#fff;font-size:12pt}
 header.top,.no-print,.appt .acts,footer{display:none!important}
 .print-only{display:block}
 main{padding:0;max-width:none}
 .cols{grid-template-columns:repeat(3,1fr);gap:8px}
 .card{border:1px solid #000;border-radius:0}
 .col h3{background:#fff;border-bottom:1px solid #000}
 .appt{border-bottom:1px solid #888;break-inside:avoid}
 .appt .warnline{color:#000;text-decoration:underline}
 .tag{border:1px solid #000;background:#fff!important;color:#000!important}
}
`;

export const JS = `
document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-print]');
  if (t) { e.preventDefault(); window.print(); }
});
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-pw]');
  if (!b) return;
  var input = document.getElementById(b.getAttribute('data-pw'));
  var show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.textContent = show ? 'Hide' : 'Show';
  b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
document.addEventListener('submit', function (e) {
  var msg = e.target.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
document.addEventListener('input', function (e) {
  if (e.target.id !== 'filter') return;
  var q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('tr[data-search]').forEach(function (tr) {
    tr.hidden = q && tr.getAttribute('data-search').indexOf(q) === -1;
  });
});
document.addEventListener('change', function (e) {
  if (e.target.hasAttribute('data-autosubmit')) e.target.form.submit();
});
`;
