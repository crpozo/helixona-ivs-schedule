// Helixona look: same tokens as Helixona Assistant's brand.css, which is modelled on helixona.com
// (black canvas, white serif headings, wide-tracked labels, champagne gold). Print stays plain white.
export const CSS = `
@font-face{font-family:"Playfair Display";font-style:normal;font-weight:400;font-display:swap;src:url("/fonts/playfair-display-400.woff2") format("woff2")}
:root{color-scheme:dark;--ink:#f4f1ea;--muted:#a9a394;--line:#2a2823;--line-gold:rgba(214,185,129,.35);--bg:#0c0c0c;--card:#151515;--card2:#1f1e1b;
--brand:#d6b981;--brand-hi:#e6cc98;--on-brand:#121212;--field:#0f0f0f;
--ok:#8fd0a6;--warn:#f1d6a0;--bad:#ff9d92;--okbg:#14291c;--warnbg:#2b2413;--badbg:#331613;--idle:#262521;
--heading:"Playfair Display",Georgia,"Times New Roman",serif;--tracking:.14em}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,system-ui,sans-serif;color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:var(--brand);text-underline-offset:3px}
a:hover{color:var(--brand-hi)}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
header.top{background:#000;border-bottom:1px solid var(--line-gold);display:flex;gap:12px 32px;align-items:center;padding:14px 28px;flex-wrap:wrap}
header.top .logo{display:flex;align-items:center;gap:16px;text-decoration:none}
header.top .logo img{height:36px;width:auto;display:block}
header.top .logo span{font-family:var(--heading);font-size:19px;color:#fff;border-left:1px solid var(--line-gold);padding-left:16px;white-space:nowrap}
header.top nav{display:flex;gap:24px;flex:1}
header.top nav a{color:var(--muted);text-decoration:none;font-size:12px;letter-spacing:var(--tracking);text-transform:uppercase;padding:6px 0;border-bottom:2px solid transparent;white-space:nowrap}
header.top nav a:hover{color:var(--brand-hi)}
header.top nav a.on{color:var(--brand);border-color:var(--brand)}
header.top .who{font-size:13px;color:var(--muted)}
main{max-width:1280px;margin:0 auto;padding:28px 28px 60px}
h2{font-family:var(--heading);font-weight:400;font-size:30px;line-height:1.2;color:#fff;margin:0}
.bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:20px}
.bar .grow{flex:1}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
.scroll{overflow-x:auto}
.pad{padding:18px}
table{border-collapse:collapse;width:100%}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:.1em;color:var(--brand);background:#000;white-space:nowrap}
tbody tr:hover td{background:var(--card2)}
tr.first td{border-top:1px solid var(--line-gold)}
td.patient{font-weight:600;color:#fff}
td.num{white-space:nowrap}
.tag{display:inline-block;padding:1px 10px;border-radius:99px;font-size:12px;font-weight:600;white-space:nowrap}
.tag.active{background:var(--okbg);color:var(--ok)}
.tag.expiring{background:var(--warnbg);color:var(--warn)}
.tag.expired,.tag.none{background:var(--badbg);color:var(--bad)}
.tag.completed,.tag.pending{background:var(--idle);color:var(--muted)}
td.exp.expired{color:var(--bad);font-weight:600}
.btn,button{font:inherit;border:1px solid var(--line-gold);background:transparent;color:var(--brand);padding:7px 14px;border-radius:4px;cursor:pointer;text-decoration:none;display:inline-block}
.btn:hover,button:hover{background:var(--card2);color:var(--brand-hi)}
.btn.primary,button.primary{background:var(--brand);border-color:var(--brand);color:var(--on-brand);font-size:12px;font-weight:600;letter-spacing:var(--tracking);text-transform:uppercase;padding:9px 18px}
.btn.primary:hover,button.primary:hover{background:var(--brand-hi);color:var(--on-brand)}
button.link,button.link:hover{border:0;background:none;padding:0;color:var(--brand);text-decoration:underline;text-underline-offset:3px}
button.link.danger{color:var(--muted)}
button.link.danger:hover{color:var(--bad)}
form.inline{display:inline}
input,select,textarea{font:inherit;padding:7px 10px;border:1px solid #6f6859;border-radius:6px;background:var(--field);color:var(--ink);max-width:100%}
input:focus,select:focus,textarea:focus{border-color:var(--brand);outline:none}
::placeholder{color:#8d8778;opacity:1}
label{display:block;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:4px}
summary{cursor:pointer;color:var(--brand)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
.grid .wide{grid-column:1/-1}
.grid input,.grid select,.grid textarea{width:100%}
.note{padding:11px 16px;border-radius:6px;margin-bottom:20px;border:1px solid}
.note.bad{background:var(--badbg);border-color:#7a372f;color:var(--bad)}
.note.warn{background:var(--warnbg);border-color:#6b5723;color:var(--warn)}
.muted{color:var(--muted)}
.small{font-size:13px}
.empty{padding:28px;text-align:center;color:var(--muted)}
.cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;align-items:start}
.col h3{font-family:var(--heading);font-weight:400;font-size:21px;color:var(--brand);margin:0;padding:12px 16px;background:#000;border-bottom:1px solid var(--line-gold)}
.col h3 .small{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.appt{padding:13px 16px;border-bottom:1px solid var(--line);border-left:3px solid transparent}
.appt:last-child{border-bottom:0}
.appt .time{font-weight:600;color:var(--brand)}
.appt .name{font-size:16px;font-weight:600;color:#fff;overflow-wrap:anywhere}
.appt .warnline{color:var(--bad);font-weight:600}
.appt.given{border-left-color:#4f9a6a}
.appt.problem{border-left-color:var(--bad)}
.appt .acts{margin-top:6px;display:flex;gap:16px;font-size:13px}
footer{margin-top:28px;font-size:13px;color:var(--muted)}
.print-only{display:none}
@media (max-width:860px){.cols{grid-template-columns:1fr}header.top{padding:12px 16px}main{padding:20px 16px 48px}h2{font-size:25px}}
td.links a{display:block}
tr[hidden]{display:none!important}
@media screen and (max-width:860px){
 header.top{gap:6px 24px}
 header.top .logo img{height:28px}
 header.top nav{flex-basis:100%;order:3}
 header.top nav a{padding:10px 0}
 .bar .grow{display:none}
 #filter{width:100%;font-size:16px;padding:11px 12px}
 input,select,textarea{font-size:16px}
 .bar .btn.primary{padding:12px 18px}
 /* Each prescription becomes a card: nothing to scroll sideways, links are full-size buttons. */
 .card.scroll{border:0;background:none;overflow:visible}
 table.stack,table.stack tbody{display:block}
 table.stack thead{display:none}
 table.stack tr{display:flex;flex-wrap:wrap;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin-bottom:12px}
 table.stack td{display:flex;justify-content:space-between;gap:16px;flex:1 0 100%;border:0;padding:4px 0;white-space:normal;text-align:right}
 table.stack tbody tr:hover td{background:none}
 table.stack td[data-label]::before{content:attr(data-label);color:var(--muted);text-align:left;white-space:nowrap}
 table.stack td:empty{display:none}
 table.stack td.patient{flex:1 1 60%;order:-2;font-size:17px;text-align:left}
 table.stack td.status{flex:0 0 auto;order:-1}
 table.stack td.links{flex:1 1 auto;gap:10px;padding:10px 10px 0 0;justify-content:flex-start;flex-wrap:wrap}
 table.stack td.links a{flex:1 1 auto;text-align:center;text-decoration:none;border:1px solid var(--line-gold);border-radius:6px;padding:11px 14px}
 .appt .acts{flex-wrap:wrap;gap:10px}
 .appt .acts a,.appt .acts button.link{display:inline-block;text-decoration:none;border:1px solid var(--line-gold);border-radius:6px;padding:9px 13px}
}
@media print{
 @page{margin:12mm}
 :root{color-scheme:light;--ink:#000;--muted:#333;--line:#888;--line-gold:#000;--bg:#fff;--card:#fff}
 body{background:#fff;color:#000;font-size:11pt}
 header.top,.no-print,.appt .acts,footer{display:none!important}
 .print-only{display:block}
 main{padding:0;max-width:none}
 h2,.col h3,.appt .name,.appt .time,td.patient,td.exp.expired,th{color:#000}
 .cols{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
 .card{border:1px solid #000;border-radius:0;overflow:visible}
 .scroll{overflow:visible}
 .col h3,th{background:#fff;border-bottom:1px solid #000}
 .appt{border-left:0!important;padding:8px 10px;break-inside:avoid}
 .appt .warnline{color:#000;text-decoration:underline}
 .note{background:#fff!important;border-color:#000;color:#000!important}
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
