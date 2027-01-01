// Helixona look: same tokens as Helixona Assistant's brand.css, which is modelled on helixona.com
// (serif headings, wide-tracked labels, champagne gold), on white as the clinic asked; the top bar stays black.
// Every length below is written at its nominal size and drawn at that size times --z (see `drawn`, after the
// sheet): .875 on a computer screen, where the clinic found full size too large; 1 on a phone and on paper; and, for
// a patient's step screens, whatever makes a step fill the window (set by the page's script).
const SHEET = `
@font-face{font-family:"Playfair Display";font-style:normal;font-weight:400;font-display:swap;src:url("/fonts/playfair-display-400.woff2") format("woff2")}
@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:swap;src:url("/fonts/inter.woff2") format("woff2")}
:root{color-scheme:light;--ink:#1d1b17;--strong:#000;--muted:#5c5648;--line:#e3ded2;--line-gold:#c8ad76;--bg:#fff;--card:#fff;--card2:#faf6ec;--head:#f6f0e2;
--brand:#80601c;--brand-hi:#5f4611;--gold:#d6b981;--gold-hi:#e6cc98;--on-brand:#121212;--field:#fff;--edge:#8d8570;
--ok:#1c6b3c;--warn:#7a5300;--bad:#b3261e;--okbg:#e3f3e8;--warnbg:#fff1cf;--badbg:#fdecea;--idle:#efece4;
--heading:"Playfair Display",Georgia,"Times New Roman",serif;--text:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,system-ui,sans-serif;--tracking:.12em}
*{box-sizing:border-box}
/* On a computer screen everything is drawn smaller than its nominal size: at full size the clinic found it too large.
   Phones keep full-size text (smaller, they would zoom in on every box touched), and paper its own sizes. */
:root{--z:1}
@media screen and (min-width:861px){:root{--z:.875}}
body{margin:0;min-height:100vh;font:16px/1.5 var(--text);color:var(--ink);background:var(--bg);text-rendering:optimizeLegibility}
/* Headings keep the brand serif, with numerals that stand on the line; times, dates and counts line up in columns. */
h2,h3,.logo span,.log-date,table.log tr.sec th{font-variant-numeric:lining-nums}
td.num,td.exp,.time,.lights,table.log td.n{font-variant-numeric:tabular-nums}
a{color:var(--brand);text-underline-offset:3px}
a:hover{color:var(--brand-hi)}
:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
/* The site's black bar stays at the top while the page scrolls, on every screen (a very low window aside). On a narrow
   screen it is one line: the pages and the account are behind a menu button. */
.masthead{position:sticky;top:0;z-index:65}
html{scroll-padding-top:84px}
@media (max-height:520px){.masthead{position:static}html{scroll-padding-top:0}}
@media print{.masthead{position:static}}
header.top{-webkit-font-smoothing:antialiased;--brand:#d6b981;--brand-hi:#e6cc98;--muted:#a9a394;--line-gold:rgba(214,185,129,.35);background:#000;border-bottom:1px solid var(--line-gold);display:flex;gap:12px 32px;align-items:center;padding:14px 28px;flex-wrap:wrap}
header.top .logo{display:flex;align-items:center;gap:16px;text-decoration:none}
header.top .logo img{height:36px;width:auto;display:block}
header.top .logo span{font-family:var(--heading);font-size:19px;color:#fff;border-left:1px solid var(--line-gold);padding-left:16px;white-space:nowrap}
header.top nav{display:flex;gap:24px;flex:1}
header.top nav a{color:var(--muted);text-decoration:none;font-size:12.5px;font-weight:500;letter-spacing:var(--tracking);text-transform:uppercase;padding:6px 0;border-bottom:2px solid transparent;white-space:nowrap}
header.top nav a:hover{color:var(--brand-hi)}
header.top nav a.on{color:var(--brand);border-color:var(--brand)}
header.top .who{font-size:13.5px;color:var(--muted)}
header.top .menu{display:contents}header.top .menu-btn{display:none}
/* Every page has the same width and the same margins. */
main{max-width:1760px;margin:0 auto;padding:28px 28px 60px}
h2{font-family:var(--heading);font-weight:400;font-size:32px;line-height:1.2;letter-spacing:-.005em;color:var(--strong);margin:0}
.bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:20px}
.bar .grow{flex:1}
/* Changing day: the day on screen dims and cannot be typed in while the next one is on its way. */
.days [data-days-note]:empty{display:none}.days [data-days-note]{margin-right:6px}
main.changing>:not(.bar){opacity:.4;pointer-events:none;transition:opacity .15s .08s}
.loading-strip{position:fixed;left:0;top:0;z-index:80;width:100%;height:3px;overflow:hidden;background:var(--gold-hi);opacity:0;animation:strip-in .15s .1s forwards}
.loading-strip::before{content:"";position:absolute;left:0;top:0;bottom:0;width:35%;background:var(--brand);animation:strip 1s ease-in-out infinite}
@keyframes strip-in{to{opacity:1}}
@keyframes strip{from{transform:translateX(-100%)}to{transform:translateX(300%)}}
@media (prefers-reduced-motion:reduce){.loading-strip::before{animation:none;width:100%}}
@media print{.loading-strip{display:none}}
#filter{flex:0 1 330px;min-width:200px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
.scroll{overflow-x:auto}
.pad{padding:18px}
table{border-collapse:collapse;width:100%}
th,td{padding:10px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--brand);background:var(--head);white-space:nowrap}
tbody tr:hover td{background:var(--card2)}
tr.first td{border-top:1px solid var(--line-gold)}
td.patient{font-weight:600;color:var(--strong)}
td.num{white-space:nowrap}
.tag{display:inline-block;padding:1px 10px;border-radius:99px;font-size:12.5px;font-weight:600;white-space:nowrap}
.tag.active{background:var(--okbg);color:var(--ok)}
.tag.expiring{background:var(--warnbg);color:var(--warn)}
.tag.expired,.tag.none{background:var(--badbg);color:var(--bad)}
.tag.completed,.tag.pending,.tag.renewed,.tag.archived,.tag.unused,.tag.unsigned{background:var(--idle);color:var(--muted)}
.tag.prn{background:var(--card2);color:var(--brand-hi);box-shadow:inset 0 0 0 1px var(--line-gold)}
.tag.requested{background:var(--warnbg);color:var(--warn);box-shadow:inset 0 0 0 1px currentColor}
.filters label.check{display:flex;align-items:center;gap:7px;margin:0 0 9px;text-transform:none;letter-spacing:0;font-size:14.5px;font-weight:400;color:var(--ink);cursor:pointer}
.filters label.check input{width:16px;height:16px;margin:0;accent-color:var(--brand)}
.tag.asked{background:var(--card2);color:var(--brand-hi);box-shadow:inset 0 0 0 1px var(--line-gold)}
td.exp.expired{color:var(--bad);font-weight:600}
.btn,button{font:inherit;border:1px solid var(--line-gold);background:transparent;color:var(--brand);padding:7px 14px;border-radius:4px;cursor:pointer;text-decoration:none;display:inline-block}
.btn:hover,button:hover{background:var(--card2);color:var(--brand-hi)}
.btn.primary,button.primary{background:var(--gold);border-color:var(--gold);color:var(--on-brand);font-size:12.5px;font-weight:600;letter-spacing:var(--tracking);text-transform:uppercase;padding:9px 18px}
.btn.primary:hover,button.primary:hover{background:var(--gold-hi);color:var(--on-brand)}
button.link,button.link:hover{border:0;background:none;padding:0;color:var(--brand);text-decoration:underline;text-underline-offset:3px}
button.link.danger{color:var(--muted)}
button.link.danger:hover{color:var(--bad)}
form.inline{display:inline}
input,select,textarea{font:inherit;padding:7px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--field);color:var(--ink);max-width:100%}
input:focus,select:focus,textarea:focus{border-color:var(--brand);outline:none}
/* A time. It is typed loosely ("805", "2:30") in a box of the page's own and written out there; beside it, the tabs AM
   and PM, a minute less or more where there is room, and "Now" while it is empty. The browser's own time box keeps
   the value, out of sight; on paper it is the one that shows. */
@media screen{input.kept{display:none!important}}
@media print{.clock{display:none!important}}
.clock{position:relative;display:block}.clock .clock-in{width:100%}
.clock-acts{position:absolute;right:5px;top:50%;transform:translateY(-50%);display:flex;gap:4px;align-items:center}
.clock-acts button,table.log .clock-acts .now{position:static;transform:none;min-height:0;padding:1px 7px;font-size:12px;font-weight:600;line-height:1.5;letter-spacing:0;text-transform:none;border-radius:5px;background:var(--card2);color:var(--brand-hi)}
.clock-acts button:hover{background:var(--gold-hi)}
.clock-acts .min,.clock:not(.has) .clock-acts .halves,.clock.has .clock-acts [data-now]{display:none}
.clock-acts .halves{display:inline-flex}
.clock-acts button.half{padding:1px 5px;font-size:11.5px;border-radius:5px 0 0 5px;background:var(--card);color:var(--muted)}.clock-acts button.half+.half{border-radius:0 5px 5px 0;margin-left:-1px}
.clock-acts button.half.on,.clock-acts button.half.on:hover,table.log.one .clock-acts button.half.on{background:var(--brand);border-color:var(--brand);color:#fff}
.clock.has .clock-in{padding-right:66px}.clock:not(.has) .clock-in{padding-right:50px}
:is(td,.fld):has(>input.kept.unsaved) .clock-in{border-color:var(--bad)!important;background-color:var(--badbg)!important}
.grid .clock .clock-acts{right:8px;gap:6px}.grid .clock .clock-acts button{padding:5px 10px;font-size:13px}
.grid .clock.has .clock-acts .min{display:inline-block}.grid .clock.has .clock-in{padding-right:176px}
table.log.one .clock .clock-in{height:44px;min-height:44px;padding:7px 12px;font-size:16px;font-weight:400;width:100%;min-width:0;border:1px solid var(--edge);border-radius:6px;background-color:var(--field);field-sizing:fixed;display:block}
table.log.one .clock.has .clock-in{padding-right:176px}table.log.one .clock:not(.has) .clock-in{padding-right:72px}
table.log.one .clock-acts{right:7px;gap:6px}
table.log.one .clock-acts button,table.log.one .clock-acts .now{height:30px;padding:0 11px;font-size:14px;line-height:28px;background:var(--card)}
table.log.one .clock.has .clock-acts .min{display:inline-block;width:30px;padding:0;font-size:18px;font-weight:400;text-align:center}
table.log.one .clock-acts button.half{padding:0 9px;font-size:13px}
/* Sending to eCW has eCW's own blue, wherever it is: no other button of the site looks like it. */
:root{--ecw:#1a6fb8;--ecw-hi:#17324f;--ecw-bg:#eef6fc;--ecw-line:#9cc7e8}
button.ecw-go{display:inline-flex;gap:8px;align-items:center;background:var(--ecw);border-color:var(--ecw);color:#fff;font-size:12.5px;font-weight:600;letter-spacing:var(--tracking);text-transform:uppercase;padding:9px 16px;white-space:nowrap}
button.ecw-go:hover{background:var(--ecw-hi);border-color:var(--ecw-hi);color:#fff}button.ecw-go:disabled{opacity:.55}
button.ecw-go svg{width:16px;height:16px;flex:none}
.ecw-badge{display:none}
/* A question asked over the page ("Are you sure?"). */
dialog.askbox{border:1px solid var(--line-gold);border-radius:8px;padding:20px 22px 18px;width:440px;max-width:calc(100% - 32px);background:var(--card);color:var(--ink);box-shadow:0 20px 50px rgba(40,30,10,.3)}
dialog.askbox::backdrop{background:rgba(29,27,23,.45)}
dialog.askbox h3{font-family:var(--heading);font-weight:400;font-size:23px;color:var(--brand-hi);margin:0 0 8px}
dialog.askbox p{margin:0 0 18px}
dialog.askbox .acts{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
/* Dropdowns, everywhere on the site: one arrow, set in from the edge, and room for it. */
select{appearance:none;-webkit-appearance:none;padding-right:34px;background-image:url("/img/chevron.svg");background-repeat:no-repeat;background-position:right 12px center;background-size:12px 12px;text-overflow:ellipsis;cursor:pointer}
/* A newer version of the site was published while this page was open. */
.update{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;padding:10px 16px;background:var(--brand-hi);color:#fff;font-weight:500}
.update button,.update button:hover{background:#fff;border-color:#fff;color:var(--brand-hi);padding:4px 16px;font-weight:600}
::placeholder{color:#767061;opacity:1}
/* What a box asks is said the same way everywhere: in plain letters, above it. (Small capitals are for the headings of tables.) */
label,.ask{display:block;font-size:14px;font-weight:600;line-height:1.35;color:var(--strong);margin-bottom:4px}
summary{cursor:pointer;color:var(--brand)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
.grid .wide{grid-column:1/-1}
.grid input,.grid select,.grid textarea{width:100%;min-height:44px}
.note{padding:11px 16px;border-radius:6px;margin-bottom:20px;border:1px solid}
.note.bad{background:var(--badbg);border-color:#e3a49d;color:var(--bad)}
.note.warn{background:var(--warnbg);border-color:#dcc07c;color:var(--warn)}
.note.ok{background:var(--okbg);border-color:#b5d9c2;color:var(--ok)}
/* Prescriptions list: who asked for a renewal and when, and staff notes typed right in the row. */
td.ask-cell{white-space:nowrap;font-size:14px;font-variant-numeric:tabular-nums}
td.recent{font-weight:600}
td.ask-cell .asked strong{font-weight:600}td.ask-cell .asked .muted{display:block;font-size:12.5px}
button.ask{padding:4px 11px;font-size:13.5px;white-space:nowrap}
td.remark{min-width:160px;max-width:280px;white-space:normal}
/* The list is a wide table. Patient, IV and staff notes share the room; every other column is as wide as what it holds, so no space is scattered between them. */
#gaps-table{font-size:15px}#gaps-table th,#gaps-table td{padding:12px 14px;vertical-align:top}#gaps-table th{font-size:12px;white-space:nowrap}
#gaps-table td.patient{min-width:160px;font-weight:600}#gaps-table td.visits{min-width:260px;line-height:1.6}#gaps-table td.visits a{white-space:nowrap}#gaps-table td.visits a.today{font-weight:700}
#gaps-table td.iv .sub{display:block;margin-top:4px}#gaps-table td.iv .unread{color:var(--bad)}#gaps-table td.ask-cell{white-space:nowrap}#gaps-table tr[hidden]{display:none}
.bar .spans{font-size:14px;color:var(--muted)}.bar .spans a{margin-left:6px;padding:3px 9px;border:1px solid var(--line);border-radius:999px;text-decoration:none;color:inherit}.bar .spans a.on{background:var(--head);border-color:var(--line-gold);color:var(--ink);font-weight:600}
td.iv .name{display:block}td.iv .sub{display:block;margin-top:2px;line-height:1.4}td.iv .sub .unread{color:var(--bad)}
@media (min-width:861px){
#rx-table{font-size:15px}#rx-table th,#rx-table td{padding:12px 14px}
#rx-table th{font-size:12px;white-space:nowrap;vertical-align:bottom;padding-top:14px;padding-bottom:12px}
#rx-table th:nth-child(n+3):not(:nth-child(9)),#rx-table td:nth-child(n+3):not(.remark){width:1%;white-space:nowrap}
#rx-table td.patient{min-width:160px}#rx-table td.iv{min-width:240px}#rx-table td.remark{min-width:220px;max-width:none}
#rx-table th:nth-child(6),#rx-table td.recent{text-align:center}
#rx-table td.files .file{font-size:13.5px;gap:6px}
/* On a narrower window the table scrolls sideways: "Edit" and "Archive" stay in view at its right edge. */
#rx-table th:last-child,#rx-table td:last-child{position:sticky;right:0;background:var(--card);box-shadow:-1px 0 0 var(--line)}
#rx-table th:last-child{background:var(--head)}#rx-table tbody tr:hover td:last-child{background:var(--card2)}
}
/* A laptop's width: a little tighter, and the note files say only their kind and date. */
.file .narrow{display:none}
@media (min-width:861px) and (max-width:1599px){#rx-table{font-size:14px}#rx-table th,#rx-table td{padding:11px 8px}#rx-table th{font-size:11px}#rx-table td.remark{min-width:150px}#rx-table td.remark textarea{font-size:14px}#rx-table td.iv{min-width:190px}
td.ask-cell,button.ask{font-size:13.5px}#rx-table .tag{font-size:12px;padding:1px 9px}#rx-table td.files .file{font-size:13px}#rx-table .file .wide{display:none}#rx-table .file .narrow{display:inline}}
td.remark textarea{display:block;width:100%;min-height:34px;padding:6px 8px;border-color:transparent;background:transparent;resize:none;field-sizing:content;font-size:14.5px;line-height:1.35}
tr:hover td.remark textarea{border-color:var(--line)}
td.remark textarea:focus{border-color:var(--brand);background:var(--field)}
td.remark textarea.unsaved{border-color:var(--bad);background:var(--badbg)}
td.remark textarea::placeholder{color:var(--edge);opacity:.7}
#rx-status:empty{display:none}#rx-status.bad{color:var(--bad);font-weight:600}
/* Edit prescription: what it is at the top, fields that line up, then what staff do with it. */
.rx-head{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:center;margin-bottom:16px}
.rx-head .who{display:flex;flex-direction:column;gap:2px;flex:1 1 320px}.rx-head .who strong{font-size:19px;color:var(--strong)}
.rx-head .state{display:flex;gap:8px;flex-wrap:wrap}
.rx-head .files{flex:1 0 100%;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:12px;border-top:1px solid var(--line)}
.rx-form .fields{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px 18px;align-items:end}
.rx-form .fields .two{grid-column:span 2}.rx-form .fields .all{grid-column:1/-1}
.rx-form .fields input,.rx-form .fields textarea{width:100%}.rx-form .fields input{height:42px}
.rx-form .from-ecw{margin:0 0 18px;padding:9px 13px;border-radius:6px;background:var(--warnbg);color:var(--warn);font-size:14.5px}
.rx-form .form-acts{margin:18px 0 0;display:flex;gap:10px;align-items:center}
.rx-acts{margin-top:16px}.rx-acts form{margin:0}.rx-acts button{white-space:nowrap;min-width:170px}
.rx-acts .act{display:flex;gap:20px;align-items:center;justify-content:space-between;padding:15px 20px}
.rx-acts .act+.act{border-top:1px solid var(--line)}.rx-acts .act>div{flex:1}
button.strong{background:var(--brand);border-color:var(--brand);color:#fff}button.strong:hover{background:var(--brand-hi);border-color:var(--brand-hi);color:#fff}
@media (max-width:860px){.rx-form .fields{grid-template-columns:1fr 1fr}.rx-acts .act{flex-direction:column;align-items:flex-start;gap:10px}}
@media (max-width:520px){.rx-form .fields{grid-template-columns:1fr}.rx-form .fields .two{grid-column:auto}}
.muted{color:var(--muted)}
.small{font-size:14px}
.empty{padding:28px;text-align:center;color:var(--muted)}
.cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;align-items:start}
.col h3{font-family:var(--heading);font-weight:400;font-size:23px;color:var(--brand-hi);margin:0;padding:12px 16px;background:var(--head);border-bottom:1px solid var(--line-gold)}
.col h3 .small{font-family:var(--text)}
.appt{padding:13px 16px;border-bottom:1px solid var(--line);border-left:3px solid transparent}
.appt:last-child{border-bottom:0}
.appt .time{font-weight:600;color:var(--brand)}
.appt .name{font-size:17px;font-weight:600;letter-spacing:-.005em;color:var(--strong);overflow-wrap:anywhere}
.light{display:inline-block;width:13px;height:13px;border-radius:50%;vertical-align:-1px;margin-right:3px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.light.red{background:#d92d20}.light.yellow{background:#f2b705}.light.green{background:#2e9e5b}
.reason{font-weight:600;color:var(--warn)}.reason.red{color:var(--bad)}
.lights{display:flex;flex-wrap:wrap;gap:6px 24px;margin:0 0 16px;font-size:15px}
.appt.is-green{border-left-color:#2e9e5b}.appt.is-yellow{border-left-color:#f2b705}.appt.is-red{border-left-color:#d92d20;background:var(--badbg)}
.appt .acts{margin-top:6px;display:flex;gap:16px;font-size:14px}
footer{margin-top:28px;font-size:14px;color:var(--muted)}
.print-only{display:none}
@media (max-width:860px){.cols{grid-template-columns:1fr}header.top{padding:12px 16px}main{padding:20px 16px 48px}h2{font-size:25px}}
td.links a{display:block}
td.links button.link{display:block;margin-top:6px;color:var(--muted)}td.links button.link:hover{color:var(--bad)}
/* A saved eCW note, shown as the PDF file it is: its name opens it in a new tab, the arrow downloads it. */
.sprite{position:absolute;width:0;height:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.file{display:inline-flex;align-items:center;gap:7px;vertical-align:middle;padding:4px 9px 4px 7px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--ink);text-decoration:none;font-size:13.5px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums}
.file .pdf,.file .go{flex:none;display:block}
.file .go{margin-left:3px;padding-left:8px;border-left:1px solid var(--line);box-sizing:content-box;color:var(--brand)}
.file:hover{background:var(--card2);border-color:var(--line-gold);color:var(--brand-hi)}
.file:focus-visible{outline:2px solid var(--brand);outline-offset:1px}
td.files{white-space:normal}
td.files .file{display:flex;width:max-content;margin:3px 0}
.appt .acts{align-items:center;flex-wrap:wrap;row-gap:8px}.appt .acts>a,.appt .acts button.link{white-space:nowrap}
tr[hidden],[hidden]{display:none!important}
.filters{display:flex;flex-wrap:wrap;gap:12px 16px;align-items:flex-end;margin:0 0 18px}
.filters .m-sort{display:none}
.filters #f-count{margin-left:auto}
th button.sort,th button.sort:hover{border:0;background:none;padding:0;font:inherit;color:inherit;letter-spacing:inherit;text-transform:inherit;white-space:nowrap}
th button.sort::after{content:"↕";opacity:.45;margin-left:5px;letter-spacing:0}
th[aria-sort=ascending] button.sort::after{content:"▲";opacity:1}
th[aria-sort=descending] button.sort::after{content:"▼";opacity:1}
@media screen and (max-width:860px){
 html{scroll-padding-top:64px}
 header.top{gap:6px 16px;position:relative;flex-wrap:nowrap}
 header.top .logo{min-width:0;gap:12px}header.top .logo img{height:28px}header.top .logo span{padding-left:12px}
 header.top .menu-btn,header.top .menu-btn:hover{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-left:auto;width:44px;height:40px;min-height:0;padding:0;border:1px solid var(--line-gold);border-radius:6px;background:none;color:var(--brand)}
 header.top .menu-btn svg{width:22px;height:22px}
 header.top .menu-btn[aria-expanded=true]{background:rgba(214,185,129,.18)}
 header.top .menu{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;background:#000;border-top:1px solid var(--line-gold);border-bottom:1px solid var(--line-gold);padding:2px 16px 14px;box-shadow:0 16px 24px rgba(0,0,0,.28)}
 header.top.open .menu{display:flex}
 header.top nav{flex:none;flex-direction:column;gap:0}
 header.top nav a,header.top nav a.on{padding:14px 2px;font-size:14px;letter-spacing:.06em;border-bottom:1px solid rgba(214,185,129,.2)}
 header.top nav a.on{font-weight:600}
 header.top .who{padding:13px 2px 0;font-size:14px;overflow-wrap:anywhere}
 .bar .grow{display:none}
 .filters>div{flex:1 1 45%}.filters .m-sort{display:block}.filters select,.filters input{width:100%}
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
 table.stack td.links button.link{flex:1 1 auto;margin:0;text-align:center;text-decoration:none;border:1px solid var(--line);border-radius:6px;padding:11px 14px}
 table.stack td.files{flex:1 0 100%;flex-wrap:wrap;gap:8px;justify-content:flex-start;padding:10px 0 0}
 table.stack td.files .file{margin:0}
 .file{padding:9px 12px 9px 9px}
 .appt .acts a.file{border:1px solid var(--line);border-radius:6px;padding:9px 12px 9px 9px;display:inline-flex}
 .appt .acts{flex-wrap:wrap;gap:10px}
 .appt .acts a,.appt .acts button.link{display:inline-block;text-decoration:none;border:1px solid var(--line-gold);border-radius:6px;padding:9px 13px}
}
@media screen{table.log{font-size:15px}}
table.log{min-width:1500px;--vit:#fff2cc;--iv:#d9ead3;--nad:#fce5cd;--push:#d0e0e3;--pig:#d9d2e9;--add:#f9dcc4;--glut:#ead1dc;--pull:#dd7e6b}
table.log th,table.log td{border:1px solid var(--line);padding:4px 6px;vertical-align:middle}
table.log thead th{text-align:center}
table.log thead th.g-vit,table.log thead th.g-iv,table.log thead th.g-nad,table.log thead th.g-push,table.log thead th.g-glut,table.log thead th.g-pull{color:#1c1a15}
table.log th.g-vit{background:var(--vit)}table.log th.g-iv{background:var(--iv)}table.log th.g-nad{background:var(--nad)}
table.log th.g-push{background:var(--push)}table.log th.g-pig{background:var(--pig)}table.log th.g-add{background:var(--add)}table.log thead th:is(.g-add,.g-pig){color:#1c1a15}table.log th.g-glut{background:var(--glut)}table.log th.g-pull{background:var(--pull)}
table.log .start{border-left:2px solid var(--brand)}
table.log tr.sec th{text-align:left;font-family:var(--heading);font-size:16px;letter-spacing:0;text-transform:none;padding:7px 12px}
table.log td.n{color:var(--muted);text-align:right}
table.log td.patient{white-space:nowrap;position:sticky;left:0;background:var(--card);z-index:1;font-weight:600}
table.log td.valid{min-width:170px;max-width:210px}table.log td.valid .reason{font-size:12.5px;line-height:1.3;margin-top:2px}table.log td.valid .small{font-size:12px;line-height:1.3}
table.log td.f-visitType select{min-width:125px}
table.log tr.is-red td{background:var(--badbg)}
table.log td input,table.log td textarea,table.log td select{width:100%;min-width:64px;border-color:#d5cdbb;background-color:var(--field);padding:7px 6px;border-radius:5px;resize:none;display:block;field-sizing:content}
table.log td select,table.log .fld select{padding-right:22px;background-position:right 7px center;background-size:10px 10px}
table.log td input:hover,table.log td textarea:hover,table.log td select:hover{border-color:var(--edge)}
table.log td input:focus,table.log td textarea:focus,table.log td select:focus{border-color:var(--brand);background-color:var(--field);outline:2px solid rgba(128,96,28,.25);outline-offset:0}
/* What is filled in stands out from what is still empty. */
table.log td :is(input,textarea,select):not([data-saved=""]){border-color:#b9ab86;font-weight:500}
table.log .other{display:block}table.log .other input{border-color:var(--brand);background:var(--field)}table.log .other button{display:block;margin:3px 0 0;font-size:12px}
table.log select[hidden]{display:none}
/* The patient's name opens that patient alone. */
table.log button.pt{all:unset;display:block;cursor:pointer;font-weight:600;border-radius:3px}table.log button.pt:hover{color:var(--brand);text-decoration:underline}table.log button.pt:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
/* The five vital signs sit side by side: narrow boxes. */
table.log td:is(.f-hr,.f-rr,.f-temp,.f-o2) input{min-width:52px;width:58px}table.log td.f-vitals input{min-width:86px}
/* A box of several choices: what is chosen shows in the cell, and its list of ticks opens under it. */
table.log td:is(.f-pushes,.f-piggybacks,.f-addOns){min-width:190px;max-width:260px;white-space:normal;position:relative}
table.log .multi>summary{list-style:none;cursor:pointer;min-height:38px;padding:7px 24px 7px 8px;border:1px solid #d5cdbb;border-radius:5px;background:var(--field);font-size:13.5px;line-height:1.35;position:relative}
table.log .multi>summary::-webkit-details-marker{display:none}table.log .multi>summary::after{content:"▾";position:absolute;right:7px;top:8px;color:var(--muted);font-size:12px}
table.log .multi>summary:hover{border-color:var(--edge)}table.log .multi[open]>summary,table.log .multi>summary:focus-visible{border-color:var(--brand);outline:2px solid rgba(128,96,28,.25)}
table.log .multi:not(.usual)>summary{border-color:#b9ab86;font-weight:500}
table.log .multi.usual>summary{color:var(--muted)}table.log .multi.usual .chosen::after{content:" · as in the recipe";font-size:11.5px;white-space:nowrap}table.log .multi.usual.noted .chosen::after{content:" · as in the notes"}
table.log .choices{position:absolute;z-index:20;left:6px;top:calc(100% - 2px);min-width:250px;padding:8px 10px 10px;background:var(--card);border:1px solid var(--line-gold);border-radius:8px;box-shadow:0 10px 26px rgba(40,30,10,.2)}
table.log .choices label,table.log .tick{text-transform:none;letter-spacing:0;font-weight:400;color:var(--ink)}
table.log .choices label{display:flex;gap:9px;align-items:center;padding:6px 4px;font-size:14px;white-space:nowrap;cursor:pointer;border-radius:4px}table.log .choices label:hover{background:var(--card2)}
table.log td .choices input,table.log .tick input{display:inline-block;width:18px;min-width:18px;height:18px;min-height:0;padding:0;margin:0;accent-color:var(--brand)}
table.log .choices .grp{display:block;margin:6px 4px 2px;font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--brand)}
table.log .choices button{display:block;margin:6px 4px 0 auto}
table.log .with{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px;align-items:end}table.log .with[hidden]{display:none}table.log .with .fld{width:auto}table.log .with .fld>span{font-size:11.5px}
table.log .with .fld :is(input,select){min-width:0;min-height:36px}table.log .with .fld>span{white-space:nowrap}
table.log .tick{display:flex;gap:8px;align-items:center;font-size:13.5px;min-height:24px;margin-bottom:4px;cursor:pointer}table.log .fld.tog{justify-content:flex-start}
table.log .fld>span i{display:block;font-style:normal;font-size:11px;opacity:.85}
table.log tbody.away td{background:var(--card2);color:var(--muted)}table.log tbody.away td.patient{position:static;font-weight:400}
/* How the day is shown: step by step (a list of patients, then one of them alone) or the whole sheet. */
.seg{display:inline-flex;border:1px solid var(--line-gold);border-radius:8px;overflow:hidden;background:var(--card)}
.seg button,.seg button:hover{all:unset;cursor:pointer;padding:8px 14px;font-size:13.5px;font-weight:500;color:var(--brand)}
.seg button+button{border-left:1px solid var(--line-gold)}
.seg button[aria-pressed=true]{background:var(--brand);color:#fff}
.seg button:focus-visible{outline:2px solid var(--brand);outline-offset:-3px}
@media screen{main:not(.v-sheet) .logwrap:not(.one){display:none}main.v-sheet .visits,main.v-one .visits{display:none}}
/* The day's patients, under their IV column as on the Daily schedule; each one says how far the visit is. */
.visits{margin-bottom:20px}.visits .vhint{margin:-6px 0 16px;font-size:14px}
.visit,.visit:hover{all:unset;box-sizing:border-box;display:grid;grid-template-columns:1fr auto;gap:1px 12px;align-items:baseline;width:100%;padding:13px 16px;border-bottom:1px solid var(--line);border-left:3px solid transparent;cursor:pointer}
.visit:last-child{border-bottom:0}.visit:hover{background:var(--card2)}
.visit:focus-visible{outline:2px solid var(--brand);outline-offset:-2px}
.visit.is-green{border-left-color:#2e9e5b}.visit.is-yellow{border-left-color:#f2b705}.visit.is-red,.visit.is-red:hover{border-left-color:#d92d20;background:var(--badbg)}
.visit .vtime{grid-area:1/1;font-weight:600;color:var(--brand)}
.visit .vstate{grid-area:1/2;justify-self:end}
.tag.vstate,.tag.rx.none{background:var(--idle);color:var(--muted)}.tag.vstate.going{background:var(--warnbg);color:var(--warn)}.tag.vstate:is(.fin,.sent){background:var(--okbg);color:var(--ok)}
.visit .vname{grid-area:2/1/3/-1;font-size:17px;font-weight:600;letter-spacing:-.005em;color:var(--strong);overflow-wrap:anywhere}
.visit .viv{grid-area:3/1/4/-1;display:flex;gap:1px 12px;flex-wrap:wrap;align-items:center}.visit .viv b{font-weight:400}
.vrx{display:inline-flex;gap:4px;align-items:center;font-size:14px;color:var(--muted)}.visit.is-yellow .vrx{color:var(--warn);font-weight:600}.visit.is-red .vrx{color:var(--bad);font-weight:600}
.visit .vsteps{grid-area:4/1;display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}
.vsteps i{font-style:normal;font-size:12.5px;line-height:1.5;padding:0 9px;border-radius:99px;border:1px solid var(--line);color:var(--muted);background:var(--card);white-space:nowrap}
.vsteps i.done{background:var(--okbg);border-color:#b7dcc4;color:var(--ok)}.vsteps i.done::before{content:"✓ "}
.vsteps i.part{background:var(--warnbg);border-color:#ecd9a0;color:var(--warn)}
.visit .vgo{grid-area:4/2;align-self:end;font-size:14px;color:var(--brand);text-decoration:underline;text-underline-offset:3px;white-space:nowrap}
.visit .vwho{grid-area:5/1/6/-1;justify-self:start;margin-top:5px;padding:0 8px;border-radius:3px;color:#fff;font-size:12px;font-weight:600;line-height:18px}
.vaway{margin-top:18px}.vaway h3{font-family:var(--heading);font-weight:400;font-size:23px;color:var(--brand-hi);margin:0 0 6px}.vaway .gone{padding:4px 0}
/* One patient alone, one step on screen. It is a page like the others: the same bar at the top, the same width, the same
   headings, boxes and buttons. The boxes are the sheet's own row, laid out as a form; the step's card reaches the foot of
   the window, so a step is all in sight at once (if a small window cannot hold it, only the boxes scroll). */
.off-step{display:none!important}
/* Where the page itself moves the focus (a step's title, the card gone back to), no frame is drawn: a frame is for where a person put it. */
.step-head h3:focus,.quiet:focus,.quiet:focus-visible{outline:none!important}
@media screen{main.v-one{padding-top:16px;padding-bottom:12px}main.v-one>:not(.logwrap){display:none}}
.logwrap.one{max-height:none;overflow:visible;border:0;background:none;border-radius:0;--gap:14px}
/* A low window: a little less air, so a step still fits it. */
@media screen and (max-height:820px){.logwrap.one{--gap:9px}table.log.one .site-hint{display:none}.stepper{padding-top:6px;padding-bottom:6px}}
@media screen and (min-width:901px) and (min-height:520px){
 body.v-one{height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden}
 body.v-one>.masthead{flex:0 0 auto}
 main.v-one{flex:1 1 auto;min-height:0;width:100%;display:flex;flex-direction:column}
 main.v-one>.logwrap.one{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column}
 .logwrap.one>*{flex:0 0 auto;min-width:0;max-width:100%}
 .logwrap.one>table.log.one{flex:1 1 auto;min-height:0;width:100%;display:flex;flex-direction:column;overflow-y:auto;overscroll-behavior:contain}
 .logwrap.one>table.log.one>tbody{display:contents}
 .logwrap.one>table.log.one>tbody.away{display:none}
 .logwrap.one>table.log.one tr.on{flex:0 0 auto}
 .logwrap.one>table.log.one tr.on+tr.more{flex:0 0 auto;margin-top:auto}
 .logwrap.one>.review:not([hidden]){flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
 /* Where the IV went in: the drawing grows with the window, up to a size that is easy to press and not overbearing.
    Its row takes the height that the step's other boxes leave; the drawing sits in the middle of the room beside
    the selected site. */
 .logwrap.one>table.log.one[data-at="1"] tr.on{flex:1 1 auto;grid-template-rows:minmax(min-content,1fr) auto}
 .logwrap.one>table.log.one tr.on>td.f-ivLocation{display:flex;flex-direction:column;min-height:0}
 .logwrap.one>table.log.one td.f-ivLocation .sites{flex:1 1 auto;min-height:0}
 .logwrap.one>table.log.one td.f-ivLocation .sites .figure{flex:1 1 0;max-width:none;min-height:140px;position:relative}
 .logwrap.one>table.log.one td.f-ivLocation .sites .figure svg{position:absolute;inset:0;margin:auto;width:100%;max-width:940px;height:100%}
 /* A step of few boxes gives them more room: the vital signs spread over the card. */
 .logwrap.one>table.log.one[data-at="0"] tr.on{flex:1 1 auto;align-content:space-evenly}
}
.ic{display:inline-flex;flex:none;width:20px;height:20px;color:var(--brand)}.ic svg{display:block;width:100%;height:100%}
/* Who it is: a card like any other, with the patient's name as the page's title. */
.one-bar{display:flex;gap:6px 14px;align-items:center;flex-wrap:wrap;padding:6px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card)}
.one-bar h2{font-size:25px}.one-bar .l2{font-size:15px}.one-bar button{padding-top:6px;padding-bottom:6px}
.one-bar .avatar{flex:none;width:38px;height:38px;border-radius:50%;border:1px solid var(--line-gold);display:grid;place-items:center;font-size:14px;font-weight:600;letter-spacing:.03em;color:var(--brand);background:var(--head)}
.one-bar .whom{flex:1;min-width:230px}
.one-bar .l1{display:flex;gap:2px 12px;align-items:center;flex-wrap:wrap}
.one-bar .l2{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.one-bar .l2 .ic{width:17px;height:17px;color:var(--muted)}.one-bar .l2 .dot{color:var(--muted);margin:0 3px}
.one-bar .place{white-space:nowrap;font-variant-numeric:tabular-nums}
.one-bar button{white-space:nowrap}.one-bar button[disabled],.step-foot button[disabled]{opacity:.4;cursor:default}
/* Where the visit is: the steps on one line. */
.stepper{list-style:none;display:flex;align-items:center;margin:0;padding:12px 8px;font-size:18px}
.stepper li{display:flex;align-items:center;flex:1 1 auto;min-width:0}.stepper li:last-child{flex:0 0 auto}
.stepper li:not(:last-child)::after{content:"";flex:1;height:1px;min-width:12px;margin:0 12px;background:var(--line-gold)}
.stepper .pill,.stepper .pill:hover{all:unset;box-sizing:border-box;display:flex;gap:11px;align-items:center;cursor:pointer;color:var(--ink);white-space:nowrap;border-radius:99px;padding:3px 8px 3px 3px}
.stepper .pill:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.stepper .num{flex:none;width:36px;height:36px;border-radius:50%;border:1px solid var(--edge);display:grid;place-items:center;font-size:16px;font-weight:600;color:var(--ink);background:var(--card);font-variant-numeric:lining-nums}
.stepper .pill:hover .num{border-color:var(--brand)}
.stepper .pill.done .num{color:var(--ok);border-color:#b7dcc4;background:var(--okbg)}
.stepper .pill.part .num{color:var(--warn);border-color:#ecd9a0;background:var(--warnbg)}
.stepper .pill.on .num{background:var(--brand);border-color:var(--brand);color:#fff;box-shadow:0 0 0 4px var(--head)}
.stepper .pill.on .lbl{color:var(--brand);font-weight:600}
/* The step: one card, with its title as the Daily schedule's columns have theirs, from the title to the buttons. */
.step-head{display:flex;gap:6px 12px;align-items:center;flex-wrap:wrap;padding:11px 16px;border:1px solid var(--line);border-bottom:1px solid var(--line-gold);border-radius:8px 8px 0 0;background:var(--head)}
.step-head>.ic{width:24px;height:24px;color:var(--brand-hi)}
.step-head h3{font-family:var(--heading);font-weight:400;font-size:23px;line-height:1.25;color:var(--brand-hi);margin:0}
.step-head p{flex:1;min-width:200px;margin:0}
.step-head .saved{display:flex;gap:8px;align-items:center;white-space:nowrap}.step-head .saved .ic{color:var(--muted)}
.step-head .saved #log-status.bad{white-space:normal;max-width:340px}
.step-head .saved #log-undo{padding:3px 11px;font-size:14px}
.review,table.log.one{border:0;border-left:1px solid var(--line);border-right:1px solid var(--line);background:var(--card)}
.step-foot{display:flex;gap:10px 18px;align-items:center;flex-wrap:wrap;padding:0 16px 14px;border:1px solid var(--line);border-top:0;border-radius:0 0 8px 8px;background:var(--card)}
.step-foot::before{content:"";flex:1 0 100%;height:1px;margin:var(--gap) 0 4px;background:var(--line)}
.step-foot .grow{flex:1}.step-foot .gone,.step-foot .gone:hover{color:var(--bad)}
.one-info{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px;font-size:14px;color:var(--muted)}.one-info .grow{flex:1}
/* The boxes. */
table.log.one{min-width:0;display:block;font-size:16px}table.log.one tbody{display:block}
table.log.one thead,table.log.one tr.sec,table.log.one tr[data-row]:not(.on),table.log.one tr.more,table.log.one tbody.away,table.log.one [data-close],table.log.one .panel .panel-head,table.log.one .more-btn,table.log.one [data-multi-done]{display:none}
table.log.one tr.on{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap) 20px;padding:16px 16px 4px;background:none;border:0;border-radius:0;margin:0}
table.log.one tr.on>td{display:block;grid-column:span 4;border:0;padding:0;position:relative;left:auto;right:auto;box-shadow:none;background:none!important;min-width:0;max-width:none}
table.log.one tr.on>td:not([data-phase]){display:none}
table.log.one tr.on>td[data-label]::before{content:none}
table.log.one .ask{display:flex;gap:7px;align-items:center;white-space:nowrap;text-transform:none;letter-spacing:0}
table.log.one .hint{margin:4px 2px 0;font-size:14px;color:var(--muted)}
table.log.one tr.on>td>:is(input,select,textarea),table.log.one .other input,table.log.one .bp2 input,table.log.one tr.more .panel .fld :is(input:not([type=checkbox]),select),table.log.one .with .fld :is(input,select){height:44px;min-height:44px;padding:7px 12px;font-size:16px;font-weight:400;width:100%;min-width:0;border:1px solid var(--edge);border-radius:6px;background-color:var(--field);field-sizing:fixed;display:block}
table.log.one tr.on>td>select,table.log.one tr.more .panel .fld select:not([type]),table.log.one .with .fld select{padding-right:38px;background-position:right 13px center;background-size:12px 12px}
table.log.one tr.on>td>textarea{height:auto;line-height:1.45;padding-top:9px;field-sizing:content}
table.log.one :is(input,select,textarea):not([type=checkbox]):focus{border-color:var(--brand);outline:2px solid rgba(128,96,28,.25);outline-offset:0}
table.log.one :is(td,.fld) :is(input,textarea,select):not([data-saved=""]){font-weight:500}
table.log.one tr.on>td[data-unit]::after{content:attr(data-unit);position:absolute;right:12px;bottom:10px;line-height:24px;color:var(--muted);pointer-events:none}
table.log.one tr.on>td[data-unit]>input{padding-right:104px}table.log.one tr.on>td[data-unit="%"]>input,table.log.one tr.on>td[data-unit="°F"]>input{padding-right:44px}table.log.one tr.on>td[data-unit="bpm"]>input{padding-right:60px}
table.log.one .bp2{display:flex;gap:10px;align-items:center}table.log.one .bp2>b{font-size:22px;font-weight:300;color:var(--muted)}
table.log.one .bp2 .u{position:relative;flex:1;min-width:0}table.log.one .bp2 .u i{position:absolute;right:12px;top:50%;transform:translateY(-50%);font-style:normal;color:var(--muted);pointer-events:none}table.log.one .bp2 input{padding-right:70px}
table.log.one td:is(.two,.picked)>:is(input,select)[data-log]{display:none}table.log.one td.two>input.unsaved~.bp2 input{border-color:var(--bad);background:var(--badbg)}
table.log.one :is(td,.fld)>.now{position:absolute;right:7px;bottom:7px;top:auto;transform:none;height:30px;padding:0 11px;font-size:14px;line-height:28px;background:var(--card)}
table.log.one :is(td,.fld):has(>.hint)>.now{bottom:32px}
/* Each step's own arrangement, over twelve columns. */
table.log.one tr.on>td.f-visitType{grid-column:1/span 5}
table.log.one tr.on>td.valid{grid-column:span 7;align-self:end;min-height:44px;display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center}table.log.one tr.on>td.valid .ask{display:none}table.log.one tr.on>td.valid .reason{margin:0}
table.log.one tr.on>td.valid>strong{font-size:0}table.log.one tr.on>td.valid>strong::after{content:"Valid prescription";font-size:16px;font-weight:500}
table.log.one tr.on.is-red>td.valid>strong::after{content:"No valid prescription";font-weight:600;color:var(--bad)}
table.log.one[data-at="0"] tr.on::before{content:"";grid-column:1/-1;grid-row:2;height:1px;background:var(--line)}
table.log.one[data-at="0"] tr.on>td:is(.f-visitType,.valid){grid-row:1}
table.log.one tr.on>td.f-vitals{grid-column:1/span 7;grid-row:3}table.log.one tr.on>td.f-hr{grid-column:span 5;grid-row:3}
table.log.one tr.on>td:is(.f-rr,.f-temp,.f-o2){grid-row:4}
table.log.one tr.on>td:is(.f-ivLocation,.f-addOns,.f-pushNotes){grid-column:1/-1}
table.log.one tr.on>td:is(.f-pullTime,.f-pullInitials){grid-column:span 3}
table.log.one tr.on>td.f-notes{grid-column:span 6}
table.log.one tr.on>td:is(.f-pushCount,.f-piggyCount){grid-column:1/span 2}table.log.one tr.on>td:is(.f-pushes,.f-piggybacks){grid-column:span 10}
table.log.one tr.on>td.f-ecw{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:12px 16px;border:1px solid var(--ecw-line);border-radius:8px;background:var(--ecw-bg)!important}table.log.one tr.on>td.f-ecw:empty{display:none}
table.log.one tr.on>td.f-ecw .ecw-badge{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;background:var(--ecw);color:#fff;font-size:14px;font-weight:600;flex:none}
table.log .ecw-state .cannot{color:var(--ink)}
table.log.one tr.on>td.f-ecw .ecw-state{flex:1 1 200px}table.log.one tr.on>td.f-ecw .ecw-state .muted{color:var(--ecw-hi);font-weight:600}
/* While the note is still to send, what sending does is said beside the button. */
table.log.one tr.on>td.f-ecw:has(>.send:not([hidden])) .ecw-state:has(>.muted)::after{content:"“Send to eCW” writes this visit’s note into the patient’s chart in eCW.";display:block;font-size:14px;color:var(--muted)}
table.log.one tr.on>td.f-ecw .send{width:auto;padding:13px 22px;font-size:13.5px}table.log.one tr.on>td.f-ecw .send svg{width:18px;height:18px}table.log.one .ecw-state{font-size:16px;margin:0}table.log.one tr.on>td.f-ecw .ecw-problems{flex:1 0 100%;margin:0}
/* Choices are on the screen, each one a box to press: no list to unfold. Where the IV went in has a drawing for each place. */
table.log.one .multi>summary{display:none}
table.log.one .choices,table.log.one .sites{position:static;box-shadow:none;min-width:0;display:flex;flex-wrap:wrap;gap:7px 8px;align-items:center;padding:0;border:0;background:none}
table.log.one .choices label,table.log.one .sites button,table.log.one .sites button:hover{all:unset;box-sizing:border-box;display:inline-flex;gap:8px;align-items:center;min-height:44px;padding:4px 14px 4px 10px;border:1px solid var(--edge);border-radius:6px;font-size:16px;font-weight:400;color:var(--ink);white-space:nowrap;background:var(--field);cursor:pointer}
table.log.one .choices label:hover,table.log.one .sites button:hover{border-color:var(--brand)}
table.log.one .choices label:has(input:checked),table.log.one .sites button.on{border-color:var(--brand);background:var(--card2);font-weight:600;box-shadow:inset 0 0 0 1px var(--brand)}
table.log.one .sites button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
table.log.one :is(.choices,.sites) .grp{display:block;margin:0 2px 0 12px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--brand)}table.log.one :is(.choices,.sites) .grp:first-child{margin-left:0}
table.log.one td .choices input{width:18px;min-width:18px;height:18px}
table.log.one .sites{gap:12px 28px;align-items:stretch;flex-wrap:nowrap}
table.log.one .site-hint{margin:-2px 0 6px}
table.log.one tr.on>td.f-ivLocation{padding-bottom:var(--gap);border-bottom:1px solid var(--line)}
table.log.one .sites .figure{flex:1 1 600px;max-width:860px;min-width:300px}table.log.one .sites .figure svg{display:block;width:100%;height:auto}
table.log.one .sites .more{flex:0 0 auto;width:330px;display:flex;flex-direction:column;justify-content:center;gap:12px;padding-left:28px;border-left:1px solid var(--line)}
table.log.one .sites .site-now{padding-bottom:12px;border-bottom:1px solid var(--line)}
table.log.one .sites .picked{display:flex;gap:8px;align-items:center;margin-top:3px;min-height:26px;font-size:19px;line-height:1.2;color:var(--strong)}table.log.one .sites .picked strong{font-weight:600}
table.log.one .sites .picked .ic{width:22px;height:22px}table.log.one .sites .picked.none{font-size:16px;color:var(--muted)}
table.log.one .sites .tiles{display:flex;flex-wrap:wrap;gap:8px;align-items:center}table.log.one .sites .kinds-title{flex:1 0 100%}
table.log.one .sites .narrow{display:none}
.sites .body{fill:var(--idle);stroke:#b9b3a4;stroke-width:1.3}
.sites .zone{cursor:pointer;outline:none}.sites .zone .hit{fill:transparent;stroke:none}
.sites .zone .shape{fill:#faf8f2;stroke:var(--edge);stroke-width:1.2;stroke-linejoin:round}
.sites .zone:hover .shape{fill:var(--gold-hi)}
.sites .zone:focus-visible .shape{stroke:var(--brand);stroke-width:2.6}
.sites .zone.on .shape{fill:var(--brand);stroke:var(--brand-hi)}
.sites .ok{fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;visibility:hidden}.sites .zone.on .ok{visibility:visible}
.sites .tk{stroke:#8d8570;stroke-width:1.2}
.sites .zl{fill:var(--ink)}.sites .zone:hover .zl,.sites .zone.on .zl{font-weight:700;fill:var(--brand-hi)}
.sites .zt{font-weight:600;letter-spacing:1.2px;fill:var(--brand)}
table.log.one td:has(>.multi.usual) .ask::after{content:"· as in this IV’s recipe";font-weight:400;color:var(--muted)}
table.log.one td:has(>.multi.usual.noted) .ask::after{content:"· as written in the notes"}
/* Rocephin's dose and time come beside the add-ons, on the same line. */
table.log.one tr.on>td.f-addOns{display:flex;flex-wrap:wrap;gap:6px 22px;align-items:center}table.log.one tr.on>td.f-addOns>.ask{flex:1 0 100%;margin-bottom:-2px}
table.log.one .with{display:flex;gap:8px 16px;align-items:center;flex-wrap:wrap;max-width:none;margin:0}table.log.one .with[hidden]{display:none}
table.log.one .with .fld{flex-direction:row;align-items:center;gap:8px;width:auto;position:relative}table.log.one .with .fld>span:not(.who){display:none}
table.log.one .with .fld .ask{margin:0}table.log.one .with .fld :is(input,select){width:170px}
/* What is asked only when it applies: under the step's own boxes. */
table.log.one tr.on+tr.more{display:block}table.log.one tr.on+tr.more>td{display:block;border:0;padding:0;background:none}
table.log.one tr.more .panel{position:static;width:auto;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap) 20px;align-items:start;margin:var(--gap) 16px 0;padding:calc(var(--gap) + 2px) 0 10px;border-top:1px solid var(--line);background:none}
table.log.one tr.more .panel>*{border:0;background:none;border-radius:0;overflow:visible}
table.log.one .opt-head{grid-column:1/-1;display:flex;gap:10px;align-items:center}.opt-head strong{font-size:17px;font-weight:600;color:var(--strong)}
table.log.one tr.more .panel>section,table.log.one tr.more .panel>section>.flds{display:contents}
table.log.one tr.more .panel h4{display:none}
table.log.one tr.more .fld{grid-column:span 4;width:auto;position:relative;justify-content:flex-start}table.log.one tr.more .fld>span:not(.who){display:none}
/* A change of hydration is one more box under what it asks ("No change" until one is chosen): the tick is for the sheet. */
table.log.one tr.more .fld.tog .tick{display:none}table.log.one tr.more .fld.tog select[hidden]{display:block!important}
table.log.one .tick{font-size:14px;font-weight:600;color:var(--strong);min-height:44px;margin:0;gap:9px;white-space:nowrap}table.log.one .tick input{width:18px;min-width:18px;height:18px;min-height:0;padding:0}
table.log.one tr.more .panel>details{grid-column:1/-1}
table.log.one tr.more .panel>details>summary{display:inline-flex;gap:8px;align-items:center;padding:1px 0;background:none!important;color:var(--brand);font-size:16px;font-weight:400;text-decoration:underline;text-underline-offset:3px;cursor:pointer;list-style:none}
table.log.one tr.more .panel>details>summary::-webkit-details-marker{display:none}table.log.one tr.more .panel>details>summary::after{content:"›"}table.log.one tr.more .panel>details[open]>summary::after{content:"⌄"}
table.log.one tr.more .panel>details>.flds{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap) 20px;padding:8px 0 0}
table.log.one tr.more .panel>details .fld{grid-column:span 3}
/* The last step: everything recorded, to read over, and the note's way to eCW. */
.review{padding:12px 16px 2px;display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:10px 12px;align-items:start}.review[hidden]{display:none}
.review .sum{grid-column:1/-1;margin:0}.review .sum.ok{color:var(--ok);font-weight:600}
.review section{border:1px solid var(--line);border-radius:8px;padding:10px 14px 11px;background:var(--card);align-self:stretch}
.review h4{display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin:0 0 4px;font-size:17px;font-weight:600;color:var(--strong);font-variant-numeric:lining-nums}
.review dl{display:grid;grid-template-columns:minmax(0,max-content) minmax(55%,1fr);gap:2px 12px;margin:0;font-size:14px;line-height:1.45}
.review dt{color:var(--muted)}.review dd{margin:0;font-weight:600;color:var(--strong);overflow-wrap:break-word}.review dd.miss{color:var(--bad)}.review dd.none{grid-column:1/-1;font-weight:400}
table.log .ecw-ask{display:flex;flex-wrap:wrap;gap:8px}table.log .ecw-ask p{flex:1 0 100%;margin:0;font-size:14px;line-height:1.4}table.log .ecw-ask button{white-space:nowrap}
table.log.one .ecw-ask{align-items:center;gap:8px 12px}table.log.one .ecw-ask p{flex:0 1 auto;font-size:16px}
@media screen and (max-width:1280px){
 .stepper li:not(:last-child)::after{margin:0 7px}.stepper .pill{gap:7px}
 table.log.one tr.more .panel>details .fld{grid-column:span 4}
}
@media screen and (max-width:900px){
 /* Narrow: the steps keep their numbers, and only the one on screen its name; the boxes come one under the other and the page scrolls. */
 .stepper .lbl{display:none}.stepper .pill.on .lbl{display:inline}.stepper li:not(:last-child)::after{margin:0 6px;min-width:8px}
 .one-bar .place{display:none}.one-bar .whom{min-width:0}
 table.log.one tr.on{column-gap:12px}
 table.log.one tr.on>td,table.log.one tr.on>td:is(.f-visitType,.valid,.f-vitals,.f-hr,.f-nadMg,.f-notes,.f-pushes,.f-piggybacks,.f-ivLocation,.f-ivStart,.f-ivInitials,.f-pullTime,.f-pullInitials){grid-column:1/-1;grid-row:auto}
 table.log.one tr.on>td:is(.f-rr,.f-temp,.f-o2){grid-column:1/-1;grid-row:auto}
 table.log.one tr.on>td:is(.f-pushCount,.f-piggyCount){grid-column:1/span 6}
 table.log.one[data-at="0"] tr.on::before{display:none}table.log.one[data-at="0"] tr.on>td:is(.f-visitType,.valid){grid-row:auto}table.log.one tr.on>td.valid{min-height:0}
 table.log.one tr.more{margin:0;border:0;background:none;padding:0}
 table.log.one tr.more .fld,table.log.one tr.more .fld.tog,table.log.one tr.more .panel>details .fld{grid-column:1/-1}
 table.log.one :is(.choices label,.sites button){white-space:normal}table.log.one .ask{white-space:normal}
 .step-foot .next{flex:1 0 100%;order:-1;text-align:center}.step-foot::before{order:-2}
 .step-head p{flex:1 0 100%;order:5;min-width:0}
}
@media screen and (min-width:601px) and (max-width:900px){
 /* An upright tablet: the short boxes go two by two; what is beside the drawing comes under it. */
 table.log.one .sites{flex-wrap:wrap}table.log.one .sites .more{width:100%;padding-left:0;border-left:0}
 table.log.one tr.on>td:is(.f-hr,.f-rr,.f-temp,.f-o2,.f-ivStart,.f-ivInitials,.f-glutGrams,.f-glutStart,.f-pullTime,.f-pullInitials){grid-column:span 6}
 table.log.one tr.more .fld,table.log.one tr.more .panel>details .fld{grid-column:span 6}
}
@media screen and (max-width:600px){
 /* A phone: the way back and the arrows on one line, the patient under them; the steps as numbers (the card names the one on screen). */
 .one-bar{gap:8px 10px;padding:10px 12px}.one-bar>button:first-child{margin-right:auto}.one-bar .avatar{display:none}
 .one-bar .whom{flex:1 0 100%;order:5}.one-bar h2{font-size:24px}
 .stepper{padding:10px 0}.stepper .pill.on .lbl{display:none}.stepper li:not(:last-child)::after{margin:0 4px;min-width:6px}
 table.log.one .sites{flex-wrap:wrap}table.log.one .sites .figure,table.log.one .site-hint{display:none}
 table.log.one .sites .more{width:100%;padding-left:0;border-left:0}table.log.one .sites .kinds-title{margin-top:6px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--brand)}
 table.log.one .sites button.narrow{display:inline-flex}table.log.one .sites .grp.narrow{display:block;flex:1 0 100%;margin:6px 0 0}
 .one-info{margin-bottom:6px}
}
/* The sheet is wider than the screen: its bar for moving sideways is easy to see and to grab. */
.logwrap{scrollbar-width:auto;scrollbar-color:#b39a5f var(--head)}
.logwrap::-webkit-scrollbar{height:16px;width:14px}.logwrap::-webkit-scrollbar-track{background:var(--head)}
.logwrap::-webkit-scrollbar-thumb{background:#b39a5f;border-radius:8px;border:3px solid var(--head)}.logwrap::-webkit-scrollbar-thumb:hover{background:var(--brand)}
/* Where someone else is: a frame in that person's colour and their name on its corner. */
table.log :is(td,.fld).held{box-shadow:inset 0 0 0 2px var(--who)}table.log td.held:not(.patient),table.log .fld.held{position:relative}
table.log td.patient.held{box-shadow:inset 0 0 0 2px var(--who),1px 0 0 var(--line-gold)}
table.log span.who,table.log .fld>span.who{position:absolute;top:-8px;right:3px;z-index:5;margin:0;padding:0 6px;border-radius:3px;color:#fff;font-size:11px;font-weight:600;line-height:16px;white-space:nowrap;pointer-events:none}
table.log .fld.held{padding:3px;margin:-3px;border-radius:6px}table.log td.patient span.who{top:2px}
.people{display:inline-flex;gap:6px;flex-wrap:wrap;align-items:center}.people .person{display:inline-flex;align-items:center;gap:6px;padding:2px 10px 2px 8px;border:1px solid var(--line);border-radius:999px;font-size:13px;background:var(--card)}
.people .person::before{content:"";width:10px;height:10px;border-radius:50%;background:var(--who)}table.log td>select,table.log td>input,table.log .other input{min-height:38px}table.log td>textarea{min-height:38px}
table.log tr.sec th span{position:sticky;left:12px;display:inline-block}
table.log tr.open>td{border-top:2px solid var(--brand)}table.log tr.open>td.patient{background:var(--card2)}
table.log tr.more>td{border-bottom:2px solid var(--brand)}
table.log .panel .panel-head{flex:1 0 100%;display:flex;gap:12px;align-items:baseline;background:none;border:0;border-radius:0;overflow:visible;font-size:14px}
table.log .panel-head strong{font-size:16px}table.log .panel-head button{margin-left:auto}
@media screen and (min-width:861px){
 /* The sheet is wide and long: its headings and the patient's name stay in sight, like frozen panes. */
 .logwrap{max-height:calc(100vh - 205px);min-height:320px;overflow:auto;overscroll-behavior:contain}
 table.log{border-collapse:separate;border-spacing:0}
 table.log th,table.log td{border-width:0 1px 1px 0}
 table.log .start{border-left-width:2px}
 table.log thead th{position:sticky;z-index:3;white-space:nowrap}
 table.log thead tr:first-child th{top:0;height:30px;padding-top:0;padding-bottom:0}
 table.log thead tr:nth-child(2) th{top:30px;box-shadow:0 2px 0 var(--line-gold)}
 table.log thead tr:nth-child(2) th:nth-child(2){left:0;z-index:4}
 /* Above the frozen "Patient name" heading, the first row of headings passes underneath: it is covered there. */
 table.log thead tr:nth-child(2) th:nth-child(2)::before{content:"";position:absolute;left:0;right:-1px;bottom:100%;height:31px;background:var(--head);border-right:1px solid var(--line)}
 table.log td.patient{z-index:2;box-shadow:1px 0 0 var(--line-gold),10px 0 10px -10px rgba(40,30,10,.35)}
 /* So does the end of the row, where its note is sent to eCW. */
 table.log td.f-ecw,table.log thead th.g-ecw{position:sticky;right:0}
 table.log td.f-ecw{z-index:2;background:var(--card);box-shadow:-1px 0 0 var(--line-gold),-10px 0 10px -10px rgba(40,30,10,.35)}
 table.log thead th.g-ecw{z-index:4}
}
table.log td.f-vitals input{min-width:90px}table.log td.f-ivLocation select{min-width:115px}table.log td.f-ivInitials select,table.log td.f-pullInitials select{min-width:140px}
table.log ::placeholder{color:#b9b3a4}
table.log td.f-pushNotes textarea{min-width:160px}table.log td.f-notes textarea{min-width:220px}
table.log :is(td,.fld):has(>input[type=time]){position:relative;min-width:138px}
table.log .log-date{display:none}table.log thead th wbr{display:none}
table.log .now{position:absolute;right:6px;top:50%;transform:translateY(-50%);padding:1px 8px;font-size:12px;background:var(--card2)}
table.log input[type=time]:not([data-saved=""])+.now,table.log input[type=time]:focus+.now{display:none}
table.log .more-btn{display:block;margin-top:3px;padding:1px 9px;font-size:12px;font-weight:400;background:var(--card)}
table.log .more-btn::after{content:" ▾"}table.log .more-btn[aria-expanded=true]::after{content:" ▴"}
table.log tr[hidden]{display:none}
table.log tr.more>td,table.log tr.more:hover>td{padding:0;background:var(--card2)}
table.log .panel{position:sticky;left:0;box-sizing:border-box;width:min(100%,calc(100vw - 58px));padding:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
table.log .panel>*{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;flex:0 1 auto}
table.log .panel h4,table.log .panel summary{margin:0;padding:6px 12px;font-size:13px;font-weight:600;color:#1c1a15}
table.log .panel .g-vit>:first-child{background:var(--vit)}table.log .panel .g-iv>:first-child{background:var(--iv)}table.log .panel .g-push>:first-child{background:var(--push)}
table.log .panel .g-nad>:first-child{background:var(--nad)}table.log .panel .g-glut>:first-child{background:var(--glut)}table.log .panel .g-pull>:first-child{background:var(--pull)}
table.log .flds{display:flex;flex-wrap:wrap;gap:10px 12px;padding:10px 12px 12px}
table.log .fld{width:150px;display:flex;flex-direction:column;justify-content:flex-end}table.log .fld>span{display:block;font-size:12.5px;color:var(--muted);margin-bottom:2px}
table.log .part .fld{width:168px}
table.log .panel .fld :is(input,select){border-color:var(--edge);background-color:var(--field);height:36px;padding:5px 8px;field-sizing:fixed}table.log .panel .fld select{padding-right:22px}
table.log .fld .now{top:auto;bottom:6px;transform:none}
table.log .parts{display:flex;flex-wrap:wrap}table.log .part+.part{border-left:1px solid var(--line)}
table.log .part h5{margin:0;padding:9px 12px 0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--brand)}table.log .part .flds{padding-top:6px}
table.log td.f-ecw{min-width:168px;max-width:260px;white-space:normal;vertical-align:middle;padding:8px 10px}table.log thead th.g-ecw{background:var(--pull);color:#1c1a15}
table.log .ecw-state{font-size:13px;line-height:1.35;margin-bottom:6px}table.log .ecw-sent{color:var(--ok);font-weight:600}
table.log td.f-ecw .send{display:flex;justify-content:center;width:100%;padding:9px 12px;font-size:13px;font-weight:600;white-space:nowrap}
table.log .ecw-problems{margin:8px 0 0;padding-left:18px;font-size:13.5px;line-height:1.45}table.log .ecw [hidden]{display:none}
table.log .unsaved{border-color:var(--bad)!important;background-color:var(--badbg)!important}
#log-status.bad{color:var(--bad);font-weight:600}
@media screen and (max-width:860px){
 #log-status{order:5;flex-basis:100%}
 .logwrap{border:0;background:none;overflow:visible}
 table.log{min-width:0}
 table.log,table.log tbody{display:block}
 table.log thead{display:none}
 table.log tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin-bottom:12px}
 table.log tr.sec{display:block;border:0;background:none;padding:6px 0;margin:0}
 table.log tr.sec th{display:block;border:0;background:none;padding:0;font-size:21px}
 table.log td{display:block;border:0;padding:0}
 table.log .start{border-left:0}
 table.log td.n{display:none}
 table.log tr[hidden]{display:none}
 table.log tr.more{display:block;padding:0;margin-top:-6px}table.log tr.more[hidden]{display:none}
 table.log .more-btn{padding:8px 14px;font-size:14px;margin-top:8px}
 table.log .panel{position:static;width:auto;padding:10px;gap:10px}table.log .panel>*{flex:1 1 100%}
 table.log .flds{display:grid;grid-template-columns:1fr 1fr;gap:10px}table.log .fld{width:auto;min-width:0!important}table.log .panel .fld :is(input,select){height:44px}
 table.log td.patient{grid-column:1/-1;position:static;font-size:17px;white-space:normal}
 table.log td.f-vitals,table.log td.f-pushNotes,table.log td.f-notes,table.log td.valid,table.log td.f-ecw{grid-column:1/-1}
 table.log td.f-ecw{max-width:none;padding:0}table.log td.f-ecw:empty{display:none}
 table.log td[data-label]::before{content:attr(data-label);display:block;font-size:12px;color:var(--muted);margin-bottom:3px}
 table.log td input,table.log td textarea,table.log td select{border-color:var(--edge);background-color:var(--field);min-width:0!important;min-height:44px;padding:10px}table.log td select,table.log .fld select{padding-right:34px;background-position:right 12px center;background-size:12px 12px}
 table.log .now{top:auto;bottom:5px;transform:none;padding:6px 12px}
}
@media print{
 @page{margin:12mm}
 :root{--ink:#000;--muted:#333;--line:#888;--line-gold:#000;--bg:#fff;--card:#fff}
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
 .reason.red{text-decoration:underline}
 .note{background:#fff!important;border-color:#000;color:#000!important}
 .tag{border:1px solid #000;background:#fff!important;color:#000!important}
 body:has(table.log){font-size:8pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
 /* The log prints one landscape page per IV column, with room to write by hand. */
 table.log{min-width:0;table-layout:fixed;border-collapse:collapse}
 .c-n{width:1.6%}.c-patient{width:9%}.c-time{width:4.4%}.c-visitType{width:5.4%}.c-valid{width:7%}.c-vitals{width:4.4%}.c-hr{width:2.5%}.c-rr{width:2.5%}.c-temp{width:2.8%}.c-o2{width:2.5%}.c-ivLocation{width:4.4%}.c-ivStart{width:4.4%}.c-ivInitials{width:4.6%}.c-nadMg{width:2.6%}.c-pushCount{width:1.6%}.c-pushes{width:6.4%}.c-piggyCount{width:1.6%}.c-piggybacks{width:5%}.c-pushNotes{width:3.4%}.c-addOns{width:5.6%}.c-glutGrams{width:3.2%}.c-glutStart{width:4.4%}.c-pullTime{width:4.4%}.c-pullInitials{width:4.6%}
 table.log .multi>summary{border:0;padding:0;min-height:0}table.log .multi>summary::after,table.log .multi.usual .chosen::after{content:none}table.log .choices,table.log .with{display:none}
 main:has(table.log) .logwrap{border:0;margin:0;padding:0 2px 2px 0}
 table.log th,table.log td{border:1px solid #000;padding:.5mm 1mm;line-height:1.2;letter-spacing:0;overflow-wrap:anywhere}
 table.log thead th{white-space:normal;overflow-wrap:normal;font-size:6.5pt;line-height:1.15;padding:1mm .5mm}
 table.log thead th wbr{display:inline}
 table.log .log-date{display:block;text-align:left;font-family:var(--heading);font-weight:400;font-size:14pt;text-transform:none;padding:1mm}
 table.log tbody.iv+tbody.iv{break-before:page}
 table.log tr{break-inside:avoid;height:10.6mm}
 table.log thead tr,table.log tr.sec{height:auto}
 table.log tr.sec{break-after:avoid}
 table.log tr.sec th{font-size:13pt;padding:1mm 2mm}
 table.log .start{border-left:2px solid #000}
 table.log td.n{font-size:7pt;padding:0 .5mm}
 table.log td.patient{position:static;background:none;white-space:normal;font-size:8.5pt}
 table.log td.valid{min-width:0;max-width:none}table.log td.valid .reason,table.log td.valid .small{display:inline;font-size:6.5pt;line-height:1.15;margin:0;text-decoration:none}
 table.log td.valid{line-height:1.1}
 table.log .light{width:8px;height:8px}
 table.log tr.is-red td{background:none}
 table.log ::placeholder{color:transparent}
 table.log td input,table.log td textarea,table.log td select{min-width:0!important;padding:0 0 0 .7mm;border:0;border-radius:0;color:#000;font-size:8pt}
 table.log td select{appearance:none;white-space:normal;overflow-wrap:anywhere}
 table.log td.f-ivInitials select,table.log td.f-pullInitials select{font-size:6.5pt}
 table.log td:has(input[type=time]){min-width:0;padding:0 .5mm}
 table.log td input[type=time]{font-size:7.5pt;padding:0}
 table.log input[type=time][data-saved=""]{visibility:hidden}
 table.log input::-webkit-calendar-picker-indicator{display:none}
}
@page log{size:landscape;margin:7mm}
@media print{main:has(table.log){page:log}}
`;

/** The sheet as it is sent: each length times --z. A hairline stays a hairline, and the sizes of screens in @media stay as written. */
export const drawn = (sheet) => sheet.replace(/(@media[^{]*\{)|(-?\d*\.?\d+)px\b/g, (all, media, n) => (media || Number(n) === 1 || Number(n) === 0 ? all : `calc(${n}px*var(--z))`));
export const CSS = drawn(SHEET);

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
// ---- on a narrow screen the site's pages and the account are behind a menu button in the black bar ----
(function () {
  var top = document.querySelector('header.top'), b = top && top.querySelector('.menu-btn');
  if (!b) return;
  function set(open) { top.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open)); }
  b.addEventListener('click', function () { set(!top.classList.contains('open')); });
  document.addEventListener('click', function (e) { if (!top.contains(e.target)) set(false); });
  // Escape closes the menu, and nothing else while it is open.
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && top.classList.contains('open')) { e.stopPropagation(); set(false); b.focus(); } }, true);
})();
// ---- a newer version of the site was published while this page was open: say so, with a button that loads it ----
(function () {
  var mine = document.documentElement.getAttribute('data-version'), told = false;
  if (!mine || !window.fetch) return;
  function check() {
    if (told || document.hidden) return;
    fetch('/version', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (told || !d || !d.v || d.v === mine) return;
      told = true;
      var bar = document.createElement('div'), b = document.createElement('button');
      bar.className = 'update no-print'; bar.setAttribute('role', 'status');
      bar.appendChild(document.createTextNode('IV Schedule was updated. Reload the page to get the new version.'));
      b.type = 'button'; b.textContent = 'Reload';
      b.addEventListener('click', function () { location.reload(); });
      bar.appendChild(b);
      var top = document.querySelector('.masthead'); // above the bar of pages, and it stays in view with it
      if (top) top.insertBefore(bar, top.firstChild); else document.body.insertBefore(bar, document.body.firstChild);
    }).catch(function () {});
  }
  setInterval(check, 300000);
  document.addEventListener('visibilitychange', check);
})();
// ---- prescriptions: search, status and expiration filters, sort by any column ----
(function () {
  var table = document.getElementById('rx-table');
  if (!table) return;
  var $ = function (id) { return document.getElementById(id); };
  var body = table.tBodies[0], original = Array.prototype.slice.call(body.rows), heads = table.querySelectorAll('button.sort');
  original.forEach(function (tr) { tr.sortValues = JSON.parse(tr.getAttribute('data-sort')); tr.note = tr.querySelector('[data-remark]'); });
  var state = { sort: '', status: '', past: '', asked: '', recent: '', pat: '', exp: '', from: '', to: '' };
  var PAST = (table.getAttribute('data-past') || '').split(' '); // history: nothing is due on these. The list of them is the site's own (PAST_STATUSES).
  // Going to Edit and back keeps the view. Only these choices are kept, never the search text.
  try { Object.assign(state, JSON.parse(sessionStorage.getItem('rx-view') || '{}')); } catch (e) {}
  function apply() {
    var q = $('filter').value.trim().toLowerCase(), shown = 0, total = 0;
    var range = state.exp === 'custom' ? [state.from, state.to] : state.exp ? state.exp.split('|') : ['', ''];
    // Past ones (renewed, no longer in use, archived) show only when asked for: "All current" leaves them out.
    var is = function (tr, status) { var s = tr.getAttribute('data-status'); return status ? s === status : (!!state.past || PAST.indexOf(s) < 0); };
    var options = Array.prototype.slice.call($('f-status').options, 1), counts = options.map(function () { return 0; });
    original.forEach(function (tr) {
      var exp = tr.getAttribute('data-exp');
      var text = tr.getAttribute('data-search') + (tr.note ? ' ' + tr.note.value.toLowerCase() : '');
      var ok = (!q || text.indexOf(q) !== -1) && (!state.asked || tr.hasAttribute('data-asked') === (state.asked === 'yes'))
        && (!state.recent || (state.recent === '0' ? tr.getAttribute('data-recent') === '0' : Number(tr.getAttribute('data-recent')) >= Number(state.recent))) && (!state.pat || (/valid$/.test(state.pat) ? tr.hasAttribute('data-valid') === (state.pat === 'valid') : tr.getAttribute('data-visit') >= state.pat))
        && (!range[0] || exp >= range[0]) && (!range[1] || (exp && exp <= range[1]));
      // The number beside each status is what choosing it would show with the other filters as they are.
      if (ok) options.forEach(function (o, i) { if (is(tr, o.value)) counts[i]++; });
      if (is(tr, state.status)) total++;
      ok = ok && is(tr, state.status);
      tr.hidden = !ok; if (ok) shown++;
    });
    options.forEach(function (o, i) { o.label = o.text + ' (' + counts[i] + ')'; });
    var s = state.sort ? state.sort.split('|').map(Number) : null;
    var rows = !s ? original : original.slice().sort(function (a, b) {
      var x = a.sortValues[s[0]], y = b.sortValues[s[0]];
      if (!x !== !y) return x ? -1 : 1; // empty ones last, either way
      return x.localeCompare(y, 'en', { numeric: true }) * s[1] || a.sortValues[0].localeCompare(b.sortValues[0]) || a.sortValues[3].localeCompare(b.sortValues[3]);
    });
    rows.forEach(function (tr) { body.appendChild(tr); });
    heads.forEach(function (h, i) {
      if (s && s[0] === i) h.parentNode.setAttribute('aria-sort', s[1] > 0 ? 'ascending' : 'descending'); else h.parentNode.removeAttribute('aria-sort');
    });
    $('f-status').value = state.status; $('f-past').checked = !!state.past; $('f-asked').value = state.asked; $('f-recent').value = state.recent; $('f-pat').value = state.pat; $('f-exp').value = state.exp; $('f-from').value = state.from; $('f-to').value = state.to; $('f-sort').value = state.sort;
    document.querySelectorAll('.filters .custom').forEach(function (d) { d.hidden = state.exp !== 'custom'; });
    $('f-clear').hidden = !(q || state.status || state.past || state.asked || state.recent || state.pat || state.exp || state.sort);
    $('f-count').textContent = 'Showing ' + shown + ' of ' + total;
    try { sessionStorage.setItem('rx-view', JSON.stringify(state)); } catch (e) {}
  }
  // A saved choice that this page no longer offers (yesterday's dates, a status nobody has) is dropped.
  ['status', 'asked', 'recent', 'pat', 'exp', 'sort'].forEach(function (k) { $('f-' + k).value = state[k] || ''; if ($('f-' + k).selectedIndex < 0) state[k] = ''; });
  $('filter').addEventListener('input', apply);
  $('f-past').addEventListener('change', function () { state.past = this.checked ? '1' : ''; apply(); });
  ['status', 'asked', 'recent', 'pat', 'exp', 'from', 'to', 'sort'].forEach(function (k) { $('f-' + k).addEventListener('change', function () { state[k] = this.value; apply(); }); });
  heads.forEach(function (h, i) { h.addEventListener('click', function () { state.sort = i + '|' + (state.sort === i + '|1' ? -1 : 1); apply(); }); });
  $('f-clear').addEventListener('click', function () { $('filter').value = ''; state = { sort: '', status: '', past: '', asked: '', recent: '', pat: '', exp: '', from: '', to: '' }; apply(); });
  apply();

  // ---- in the row itself: staff notes save as they are typed, and one click records that a renewal was asked for ----
  var status = $('rx-status'), timers = new Map(), busy = 0;
  var sizes = window.CSS && CSS.supports && CSS.supports('field-sizing', 'content');
  function say(text, bad) { status.textContent = text; status.className = 'small ' + (bad ? 'bad' : 'muted'); }
  function unsaved() { return original.filter(function (tr) { return tr.note && tr.note.value.trim() !== tr.note.getAttribute('data-saved'); }); }
  // A browser that does not fit a box to its text by itself.
  function grow(box) { if (!sizes && box.scrollHeight) { box.style.height = 'auto'; box.style.height = box.scrollHeight + 2 + 'px'; } }
  if (!sizes) original.forEach(function (tr) { if (tr.note && tr.note.value) grow(tr.note); });
  function post(path, fields) {
    return fetch(path, { method: 'POST', body: new URLSearchParams(fields) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok && !r.redirected) return d;
        throw new Error(r.status === 401 || r.redirected ? 'you were signed out. Sign in again in another tab, then come back here.' : (d.error || 'please try again.'));
      });
    }, function () { throw new Error('no connection.'); });
  }
  function save(box) {
    clearTimeout(timers.get(box)); timers.delete(box);
    if (box.saving) { box.again = true; return; }
    var value = box.value.trim(), tr = box.closest('tr');
    if (value === box.getAttribute('data-saved')) { box.classList.remove('unsaved'); return; }
    box.saving = true; busy++; say('Saving…');
    post('/rx/quick/remarks', { id: tr.getAttribute('data-id'), value: value }).then(function () {
      box.saving = false; busy--;
      box.setAttribute('data-saved', value); box.classList.remove('unsaved');
      tr.sortValues[8] = value.toLowerCase(); // sorts and filters by the new text the next time they are used; the row does not jump while typing
      if (box.again || box.value.trim() !== value) { box.again = false; return save(box); }
      say(unsaved().length || busy ? 'Saving…' : 'Notes saved');
    }, function (e) {
      box.saving = false; busy--; box.classList.add('unsaved');
      timers.set(box, setTimeout(function () { save(box); }, 10000));
      say('Note NOT saved: ' + e.message, true);
    });
  }
  table.addEventListener('input', function (e) {
    var box = e.target.closest('[data-remark]');
    if (!box) return;
    grow(box);
    clearTimeout(timers.get(box));
    timers.set(box, setTimeout(function () { save(box); }, 900));
    say('Saving…');
  });
  table.addEventListener('focusin', function (e) { var box = e.target.closest('[data-remark]'); if (box) grow(box); });
  table.addEventListener('focusout', function (e) { var box = e.target.closest('[data-remark]'); if (box) save(box); });
  window.addEventListener('beforeunload', function (e) { if (unsaved().length) { e.preventDefault(); e.returnValue = ''; } });
  table.addEventListener('click', function (e) {
    var a = e.target.closest('[data-archive]');
    if (a) {
      var row = a.closest('tr'), on = a.getAttribute('data-archive');
      if (on === '1' && !window.confirm('Are you sure you want to archive this prescription?\\n\\nIt leaves the list. You can see it again, or put it back, under Status: Archived.')) return;
      a.disabled = true;
      post('/rx/quick/archive', { id: row.getAttribute('data-id'), on: on }).then(function (d) {
        row.setAttribute('data-status', d.status);
        row.sortValues[6] = d.label;
        row.querySelector('td.status').innerHTML = d.statusHtml;
        row.querySelector('td.ask-cell').innerHTML = d.askHtml;
        a.outerHTML = d.archiveHtml;
        say(on === '1' ? 'Archived. It is under Status: Archived.' : 'Put back on the list');
        apply();
      }, function (e) { a.disabled = false; say('NOT archived: ' + e.message, true); });
      return;
    }
    var b = e.target.closest('[data-renewal]');
    if (!b) return;
    var tr = b.closest('tr'), cell = b.closest('td');
    b.disabled = true;
    post('/rx/quick/renewal', { id: tr.getAttribute('data-id'), on: b.getAttribute('data-renewal') }).then(function (d) {
      cell.innerHTML = d.html;
      if (d.asked) tr.setAttribute('data-asked', ''); else tr.removeAttribute('data-asked');
      tr.sortValues[7] = d.at || '';
      say(d.asked ? 'Renewal request recorded' : 'Renewal request taken back');
      apply();
      var next = cell.querySelector('button');
      if (next && !tr.hidden) next.focus();
    }, function (e) { b.disabled = false; say('NOT recorded: ' + e.message, true); });
  });
})();
// Visits without a valid Rx: the filter, and "Request renewal" in the row (the same record as on the list).
(function () {
  var table = document.getElementById('gaps-table');
  if (!table) return;
  var filter = document.getElementById('gaps-filter'), status = document.getElementById('gaps-status'), count = document.getElementById('gaps-count');
  var all = count.textContent;
  filter.addEventListener('input', function () {
    var q = filter.value.trim().toLowerCase(), n = 0, rows = table.querySelectorAll('tbody tr');
    rows.forEach(function (tr) { tr.hidden = !!q && tr.getAttribute('data-search').indexOf(q) < 0; if (!tr.hidden) n++; });
    count.textContent = q ? n + ' of ' + rows.length + ' rows' : all;
  });
  table.addEventListener('click', function (e) {
    var b = e.target.closest('[data-renewal]');
    if (!b) return;
    var tr = b.closest('tr'), cell = b.closest('td');
    b.disabled = true;
    fetch('/rx/quick/renewal', { method: 'POST', body: new URLSearchParams({ id: tr.getAttribute('data-id'), on: b.getAttribute('data-renewal') }) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || r.redirected || !d.html) throw new Error(r.status === 401 || r.redirected ? 'you were signed out. Sign in again in another tab, then come back here.' : (d.error || 'please try again.'));
        cell.innerHTML = d.html;
        status.textContent = d.asked ? 'Renewal request recorded' : 'Renewal request taken back'; status.className = 'small muted no-print';
        var next = cell.querySelector('button');
        if (next) next.focus();
      });
    }, function () { throw new Error('no connection.'); }).catch(function (e) { b.disabled = false; status.textContent = 'NOT recorded: ' + e.message; status.className = 'small bad no-print'; });
  });
})();
document.addEventListener('change', function (e) {
  if (!e.target.hasAttribute('data-autosubmit')) return;
  if (days && e.target.closest('[data-days]')) return days.pick(e.target.value);
  e.target.form.submit();
});
// ---- treatment log: every box saves by itself; what others type shows up by itself ----
// Started again for each day shown (see "changing day"): returns how to stop it, or null where there is no log.
// ---- a time: typed loosely in a box of the page's own, and written out there with AM and PM beside it ----
// "805" is 8:05, "230" is 2:30, "1030" is 10:30; "1415" is 2:15 PM. An "a" or a "p" says which half of the day.
// Without one, it is the half that falls in the clinic's day (6 in the morning to 10 at night: "230" is the
// afternoon, "1030" the morning). Where both do (6 to 9 o'clock), it is the one that puts the time nearest to two
// hours after "near" (the visit's own time, in minutes: what is recorded for a visit is seldom before it or long
// after it) or, with no such time, the morning from 7. Never military time on screen: AM and PM are two tabs.
// Gives "HH:MM", "" for nothing typed, null for what is not a time.
function readTime(text, near) {
  var t = String(text || '').toLowerCase().replace(/[\\s.]/g, '');
  if (!t) return '';
  var half = /p/.test(t) ? 'p' : /a/.test(t) ? 'a' : '', m = /^(\\d{1,2})[:;,h]?(\\d{2})?$/.exec(t.replace(/[apm]/g, ''));
  if (!m) return null;
  var h = Number(m[1]), min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  if (h >= 1 && h <= 12) {
    var am = h % 12, pm = am + 12, inDay = function (x) { return x >= 6 && x < 22; };
    if (half) h = half === 'a' ? am : pm;
    else if (inDay(am) !== inDay(pm)) h = inDay(am) ? am : pm;
    else if (typeof near === 'number') h = Math.abs(am * 60 + min - near - 120) < Math.abs(pm * 60 + min - near - 120) ? am : pm;
    else h = am >= 7 ? am : pm;
  }
  return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
}
// The browser's own time box ("real") keeps the value and is put out of sight: what is typed goes in a plain box, with
// beside it the two tabs AM and PM (the one in force is marked; a press on the other switches), a minute less and a
// minute more where there is room, and "Now" while the box is empty.
// o.near() is the visit's time in minutes, o.changed(sure) is told of a new value (sure: the box was left, or a
// button pressed), o.bad() of something typed that is not a time, o.left() that the box was left.
function easyTime(real, o) {
  if (real.clock) return;
  o = o || {};
  var wrap = document.createElement('span'), text = document.createElement('input'), acts = document.createElement('span'), now = real.parentNode.querySelector('[data-now]'), fresh = false, written = '';
  function act(cls, label, title, press) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = label; b.title = title; b.tabIndex = -1;
    b.setAttribute('aria-label', title);
    b.addEventListener('mousedown', function (e) { e.preventDefault(); }); // the box keeps the focus
    b.addEventListener('click', press);
    acts.appendChild(b);
    return b;
  }
  function fill(all) {
    var m = /^(\\d\\d):(\\d\\d)$/.exec(real.value), h = m ? Number(m[1]) : 0;
    if (all || document.activeElement !== text) written = text.value = m ? (h % 12 || 12) + ':' + m[2] : '';
    [[am, !!m && h < 12], [pm, !!m && h >= 12]].forEach(function (tab) { tab[0].classList.toggle('on', tab[1]); tab[0].setAttribute('aria-pressed', String(tab[1])); });
    wrap.classList.toggle('has', !!m);
    text.setAttribute('data-saved', real.value); // a box that holds something is drawn as the others that do
  }
  function take(sure) {
    // What the box says was written by the page, not typed: it is not read again (it does not say AM or PM).
    if (text.value === written) return;
    var typed = text.value.trim(), value = readTime(typed, o.near ? o.near() : null);
    if (value === null) { if (sure && o.bad) o.bad(); return; }
    // While it is being typed, one or two digits are not yet a time.
    if (!sure && value && !/[ap]/i.test(typed) && typed.replace(/\\D/g, '').length < 3) return;
    written = text.value;
    if (value === real.value) return;
    real.value = value; fill(false);
    if (o.changed) o.changed(sure);
  }
  function bump(by) {
    take(true);
    var m = /^(\\d\\d):(\\d\\d)$/.exec(real.value);
    if (!m) return;
    var all = (Number(m[1]) * 60 + Number(m[2]) + by + 1440) % 1440, h = Math.floor(all / 60), min = all % 60;
    real.value = (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
    fill(true);
    if (o.changed) o.changed(Math.abs(by) > 1);
  }
  function half(afternoon) {
    take(true);
    var m = /^(\\d\\d):/.exec(real.value);
    if (m && (Number(m[1]) >= 12) !== afternoon) bump(afternoon ? 720 : -720);
  }
  act('min', '−', 'One minute earlier', function () { bump(-1); });
  act('min', '+', 'One minute later', function () { bump(1); });
  var am = act('half', 'AM', 'AM: the morning', function () { half(false); }), pm = act('half', 'PM', 'PM: the afternoon', function () { half(true); });
  var tabs = document.createElement('span');
  tabs.className = 'halves'; tabs.appendChild(am); tabs.appendChild(pm); acts.appendChild(tabs);
  wrap.className = 'clock'; acts.className = 'clock-acts no-print';
  text.type = 'text'; text.className = 'clock-in'; text.inputMode = 'numeric'; text.autocomplete = 'off'; text.maxLength = 9; text.placeholder = 'e.g. 805';
  if (real.getAttribute('aria-label')) text.setAttribute('aria-label', real.getAttribute('aria-label'));
  if (real.title) text.title = real.title;
  if (real.id) { text.id = real.id; real.removeAttribute('id'); } // its label goes to the box that is seen
  if (real.required) { text.required = true; real.required = false; }
  text.addEventListener('input', function () { take(false); });
  // Coming into the box, what it holds is selected: typing a time replaces it.
  text.addEventListener('focus', function () { fresh = true; text.select(); });
  text.addEventListener('mouseup', function (e) { if (fresh) { fresh = false; e.preventDefault(); } });
  text.addEventListener('blur', function () { fresh = false; take(true); fill(true); if (o.left) o.left(); });
  text.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { take(true); fill(true); text.select(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); bump(e.key === 'ArrowUp' ? 1 : -1); }
  });
  real.parentNode.insertBefore(wrap, real); wrap.appendChild(text); wrap.appendChild(acts);
  if (now) acts.appendChild(now);
  real.classList.add('kept'); real.tabIndex = -1; real.clock = text; real.clockFill = fill;
  fill(true);
}
function clocks() { document.querySelectorAll('form input[type=time]').forEach(function (t) { easyTime(t); }); }
function startLog() {
  clocks();
  var table = document.querySelector('table.log');
  if (!table) return null;
  var status = document.getElementById('log-status');
  var timers = new Map(), busy = 0;
  var wrap = table.closest('.logwrap'), main = document.querySelector('main'), list = document.getElementById('log-visits'), seg = document.getElementById('log-view');
  // The nurse's steps (name, title, a line of help, whether the step always needs something), and the review after them.
  var STEPS = JSON.parse(table.getAttribute('data-steps') || '[]'), REVIEW = STEPS.length;
  var oneRow = null, oneUi = null, oneAt = 0;
  function say(text, bad) { status.textContent = text; status.className = 'small no-print ' + (bad ? 'bad' : 'muted'); }
  function boxes() { return Array.prototype.slice.call(table.querySelectorAll('[data-log]')); }
  function pending() { return boxes().filter(function (b) { return b.value.trim() !== b.getAttribute('data-saved'); }); }
  function report(message) {
    var left = pending();
    if (message) return say(message, true);
    if (left.some(function (b) { return b.classList.contains('unsaved'); })) return say('Some boxes are NOT saved (in red)', true);
    say(left.length || busy ? 'Saving…' : 'All saved');
  }
  var undo = document.getElementById('log-undo'), last = [];
  function set(box, v) {
    if (box.tagName === 'SELECT' && !Array.prototype.some.call(box.options, function (o) { return o.value === v; })) box.add(new Option(v, v), box.options[box.options.length - 1]);
    box.value = v;
    paint(box);
  }
  // What goes with a box's value on screen. A list behind a tick shows only while it has something. A box of several
  // choices: its ticks and what it says follow the value kept beside it; left blank, it shows the IV's own pushes.
  function paint(box) {
    if (box.bpFill && box.bp.indexOf(document.activeElement) < 0) box.bpFill();
    if (box.siteFill) box.siteFill();
    if (box.clockFill) box.clockFill();
    var before = box.previousElementSibling;
    if (before && before.classList.contains('tick')) { before.querySelector('input').checked = !!box.value; box.hidden = !box.value; }
    if (box.type !== 'hidden') return;
    var value = box.value, usual = box.getAttribute('data-usual') || '', shown = value || usual;
    var picked = shown === 'None' ? [] : shown.split(', ').filter(Boolean);
    before.querySelectorAll('input[type=checkbox]').forEach(function (c) { c.checked = picked.indexOf(c.value) >= 0; });
    var chosen = before.querySelector('.chosen');
    chosen.textContent = shown === 'None' ? 'None' : picked.join(', ');
    if (!chosen.textContent) chosen.innerHTML = '<span class="muted">Choose…</span>';
    before.classList.toggle('usual', !value && !!usual);
    before.classList.toggle('noted', !value && !!usual && box.getAttribute('data-from') === 'notes');
    var also = box.parentNode.querySelector('.with');
    if (also) also.hidden = picked.indexOf(also.getAttribute('data-with')) < 0;
  }
  // The visit is another IV now, or its notes say otherwise: the pushes and piggybacks that go without saying are
  // others. A mast cell IV shows its own medicines.
  function otherIv(box, usual) {
    var tr = box.closest('[data-row]');
    ['pushes', 'piggybacks', 'addOns'].forEach(function (key) {
      var list = tr && tr.querySelector('[data-log=' + key + ']');
      if (list) { list.setAttribute('data-usual', usual[key] || ''); list.setAttribute('data-from', usual.from || ''); paint(list); }
    });
    if (box.getAttribute('data-log') !== 'visitType') return;
    var more = tr && tr.nextElementSibling, mast = more && more.querySelector('[data-mast]');
    if (mast && /\\bmast|\\bmcas\\b/i.test(box.value)) { mast.open = true; openMore(more, true); }
  }
  function light(row, l) {
    if (!l) return;
    row.querySelector('td.valid').innerHTML = l.html;
    var open = row.classList.contains('open'), on = row.classList.contains('on'); // its "Note details" are showing; it is the patient opened alone
    row.className = l.level ? 'is-' + l.level : '';
    row.classList.toggle('open', open); row.classList.toggle('on', on);
    var card = cardOf(row);
    if (card && typeof l.short === 'string') {
      card.className = 'visit' + (l.level ? ' is-' + l.level : '');
      var rx = card.querySelector('.vrx');
      rx.textContent = '';
      if (l.level) rx.appendChild(el('span', 'light ' + l.level));
      rx.appendChild(el('span', '', l.short));
    }
    if (row === oneRow) paintSteps();
  }
  function rowOf(box) { var tr = box.closest('tr'); return tr.getAttribute('data-row') || tr.getAttribute('data-of'); }
  // The extra boxes for the note, under each row: opened with its button, which says how many are filled in.
  function openMore(tr, open) {
    tr.hidden = !open;
    tr.previousElementSibling.classList.toggle('open', open);
    tr.previousElementSibling.querySelector('[data-more]').setAttribute('aria-expanded', String(open));
  }
  function reveal(box) {
    var more = box.closest('tr.more'), fold = box.closest('details');
    if (more) openMore(more, true);
    if (fold) fold.open = true;
  }
  function count() {
    table.querySelectorAll('tr.more').forEach(function (tr) {
      var n = Array.prototype.filter.call(tr.querySelectorAll('[data-log]'), function (b) { return b.value; }).length;
      tr.previousElementSibling.querySelector('[data-more] span').textContent = n ? ' (' + n + ')' : '';
    });
    drawList();
    if (oneRow) paintSteps();
  }
  function save(box) {
    clearTimeout(timers.get(box)); timers.delete(box);
    if (box.saving) { box.again = true; return; }
    var value = box.value.trim();
    if (value === box.getAttribute('data-saved')) { box.classList.remove('unsaved'); return report(); }
    box.saving = true; busy++; report();
    fetch('/log/save', { method: 'POST', body: new URLSearchParams({ id: rowOf(box), field: box.getAttribute('data-log'), value: value }) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.ok) { if (d.light) light(box.closest('[data-row]'), d.light); if (d.usual) otherIv(box, d.usual); return null; }
          return r.status === 401 ? 'NOT saved: you were signed out. Sign in again in another tab, then come back here.' : 'NOT saved: ' + (d.error || 'please try again.');
        });
      }, function () { return 'NOT saved: no connection. Trying again…'; })
      .then(function (problem) {
        box.saving = false; busy--;
        if (problem) { box.classList.add('unsaved'); reveal(box); timers.set(box, setTimeout(function () { save(box); }, 10000)); return report(problem); }
        if (!box.undoing) last.push([box, box.getAttribute('data-saved')]);
        box.undoing = false;
        // A name entered with "Other..." is offered in the other rows right away.
        if (value && /Initials$/.test(box.getAttribute('data-log'))) table.querySelectorAll('select[data-log$="Initials"]').forEach(function (b) { var v = b.value; set(b, value); b.value = v; });
        undo.hidden = !last.length;
        box.setAttribute('data-saved', value); box.classList.remove('unsaved'); count();
        if (days) days.forget(); // a copy of this day fetched ahead no longer says what is in it
        if (box.again || box.value.trim() !== value) { box.again = false; return save(box); }
        report();
      });
  }
  // "Other…" in a list: a box to type in takes the list's place, in the same cell. Enter or leaving it keeps what was
  // typed (it joins the list); Escape, "Back to list" or nothing typed puts the list back as it was.
  function other(box) {
    // What the list said before "Other…" was chosen: what it goes back to. (Not always what is saved: a save may be on its way.)
    var saved = typeof box.was === 'string' ? box.was : box.getAttribute('data-saved'), done = false;
    var wrap = document.createElement('span'), input = document.createElement('input'), back = document.createElement('button');
    wrap.className = 'other';
    input.type = 'text'; input.maxLength = 60; input.placeholder = 'Type it, then Enter'; input.autocomplete = 'off';
    input.setAttribute('aria-label', box.getAttribute('aria-label') + ': type another value');
    back.type = 'button'; back.className = 'link small'; back.textContent = 'Back to list';
    wrap.appendChild(input); wrap.appendChild(back);
    set(box, saved); // nothing is changed until something is typed
    box.hidden = true; box.parentNode.insertBefore(wrap, box.nextSibling);
    input.focus();
    function finish(keep) {
      if (done) return;
      done = true;
      var typed = keep ? input.value.trim() : '';
      wrap.remove(); box.hidden = false;
      if (typed) { set(box, typed); box.was = typed; save(box); }
      if (document.activeElement === document.body) box.focus();
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', function () { finish(true); });
    back.addEventListener('mousedown', function (e) { e.preventDefault(); finish(false); });
    back.addEventListener('click', function () { finish(false); });
  }
  // Every time of the sheet is typed loosely; AM or PM is worked out from the visit's own time.
  function apptAt(box) {
    var tr = box.closest('tr');
    if (tr.classList.contains('more')) tr = tr.previousElementSibling;
    var cell = tr && tr.querySelector('td[data-label="Appt time"]'), t = cell && readTime(cell.textContent);
    return t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null;
  }
  table.querySelectorAll('input[type=time][data-log]').forEach(function (box) {
    easyTime(box, {
      near: function () { return apptAt(box); },
      changed: function (sure) {
        if (sure) return save(box);
        clearTimeout(timers.get(box)); timers.set(box, setTimeout(function () { save(box); }, 900)); say('Saving…');
      },
      bad: function () { say('That is not a time. Type it like 805 or 2:30.', true); },
      left: function () { if (box.value !== box.getAttribute('data-saved')) save(box); }, // what was waiting to be saved is saved now
    });
  });
  table.addEventListener('input', function (e) {
    var box = e.target.closest('[data-log]');
    if (!box) return;
    if (box.value === '__other') return other(box);
    if (box.tagName === 'SELECT') { box.was = box.value; return save(box); }
    clearTimeout(timers.get(box));
    timers.set(box, setTimeout(function () { save(box); }, 900));
    say('Saving…');
  });
  table.addEventListener('focusin', function (e) {
    var list = e.target.closest('select[data-log]');
    if (list && list.value !== '__other') list.was = list.value;
  });
  // A tick that opens a list (a change of hydration): without the tick, nothing is recorded. And the tick boxes of a
  // box of several choices: what is ticked is kept, in the list's order; with none ticked, "None".
  table.addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-toggle')) {
      var list = t.parentNode.nextElementSibling;
      list.hidden = !t.checked;
      if (t.checked) list.focus(); else if (list.value) { list.value = ''; save(list); }
      return;
    }
    var multi = t.type === 'checkbox' && t.closest('[data-multi]');
    if (!multi) return;
    var box = multi.nextElementSibling, names = [];
    multi.querySelectorAll('input[type=checkbox]').forEach(function (c) { if (c.checked) names.push(c.value); });
    box.value = names.length ? names.join(', ') : 'None';
    paint(box); save(box);
    // The number of pushes, or of piggybacks, follows what is chosen.
    var number = { pushes: 'pushCount', piggybacks: 'piggyCount' }[box.getAttribute('data-log')];
    var n = number && box.closest('tr').querySelector('[data-log=' + number + ']');
    if (n && n.value !== String(names.length)) { set(n, String(names.length)); save(n); }
  });
  function shut(e) {
    table.querySelectorAll('details.multi[open]').forEach(function (d) { if ((!e || !d.contains(e.target)) && !(oneRow && oneRow.contains(d))) d.open = false; });
  }
  document.addEventListener('click', shut);
  // For the patient opened alone, the ticks of the step on screen are always in sight.
  table.addEventListener('toggle', function (e) {
    var d = e.target;
    if (oneRow && d.matches && d.matches('details.multi') && oneRow.contains(d) && !d.open && !d.closest('td').classList.contains('off-step')) d.open = true;
  }, true);
  table.addEventListener('focusout', function (e) {
    var box = e.target.closest('[data-log]');
    if (!box) return;
    // Blood pressure typed as digits only: 12080 becomes 120/80.
    var d = box.hasAttribute('data-bp') && /^\\d{4,6}$/.test(box.value.trim()) && box.value.trim();
    if (d) box.value = d.slice(0, d.length > 4 ? 3 : 2) + '/' + d.slice(d.length > 4 ? 3 : 2);
    save(box);
  });
  undo.addEventListener('click', function () {
    var step = last.pop();
    undo.hidden = !last.length;
    if (!step) return;
    reveal(step[0]); step[0].undoing = true; set(step[0], step[1]); (step[0].clock || step[0]).focus(); save(step[0]);
  });
  // "Send to eCW": the site says at once what is missing; otherwise the robot starts and its answer shows here by itself.
  function note(tr, n, problems) {
    var box = tr.querySelector('[data-ecw]');
    if (!box) return;
    if (n) { box.querySelector('.ecw-state').innerHTML = n.html; box.querySelector('[data-send]').hidden = !n.canSend || !!box.querySelector('.ecw-ask'); }
    var list = box.querySelector('.ecw-problems');
    list.hidden = !(problems && problems.length);
    list.textContent = '';
    (problems || []).forEach(function (p) { var li = document.createElement('li'); li.textContent = p; list.appendChild(li); });
  }
  function send(button) {
    var tr = button.closest('tr[data-row]'), state = tr.querySelector('.ecw-state');
    if (pending().length || busy) { state.innerHTML = '<span class="reason red">Wait until everything is saved, then send again.</span>'; return; }
    // Asked in the page itself, beside the button: "Yes, send it" sends.
    if (!button.sure) {
      var ask = el('div', 'ecw-ask');
      ask.appendChild(el('p', '', 'Send this note to eCW now? You then review it in eCW and lock it.'));
      ask.appendChild(button2('Yes, send it', function () { ask.remove(); button.hidden = false; button.sure = true; send(button); }, 'ecw-go'));
      ask.appendChild(button2('Not yet', function () { ask.remove(); button.hidden = false; button.focus(); }));
      button.hidden = true; button.parentNode.insertBefore(ask, button.nextSibling);
      return quiet(ask.querySelector('button'));
    }
    button.sure = false;
    button.disabled = true; tr.sending = true;
    state.innerHTML = '<span class="muted">Checking…</span>';
    fetch('/log/send', { method: 'POST', body: new URLSearchParams({ id: tr.getAttribute('data-row') }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d, signedOut: r.status === 401 }; }); }, function () { return { d: { error: 'No connection. Nothing was sent.' } }; })
      .then(function (r) {
        button.disabled = false; tr.sending = false;
        note(tr, r.d.note, r.d.problems);
        drawList(); if (oneRow) paintSteps();
        if (!r.ok && !r.d.note) state.innerHTML = '<span class="reason red"></span>', state.firstChild.textContent = r.signedOut ? 'NOT sent: you were signed out. Sign in again in another tab, then come back here.' : (r.d.error || 'NOT sent. Please try again.');
      });
  }
  // ---- step by step: the day is a list of patients; one is opened alone, with one step on screen at a time ----
  // The boxes are the sheet's own (that patient's row, and what is folded under it): only how they are shown changes.
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; }
  function button2(text, act, cls) {
    var b = el('button', cls, text);
    b.type = 'button'; b.disabled = !act;
    if (act) b.addEventListener('click', act);
    return b;
  }
  // The focus is put somewhere by the page: no frame around it, until the keyboard is used or it moves on.
  function quiet(x) {
    function off() { x.classList.remove('quiet'); x.removeEventListener('blur', off); document.removeEventListener('keydown', off, true); }
    x.classList.add('quiet'); x.focus();
    x.addEventListener('blur', off); document.addEventListener('keydown', off, true);
  }
  function dataRows() { return Array.prototype.slice.call(table.querySelectorAll('tr[data-row]')); }
  function rowById(id) { return dataRows().filter(function (tr) { return tr.getAttribute('data-row') === id; })[0]; }
  function cardOf(tr) {
    return list ? Array.prototype.filter.call(list.querySelectorAll('[data-visit]'), function (c) { return c.getAttribute('data-visit') === tr.getAttribute('data-row'); })[0] : null;
  }
  // The boxes of one step of a visit, and how far that step is: 'done', 'part' (begun) or ''.
  function partsOf(tr, i) {
    var out = [];
    [tr, tr.nextElementSibling].forEach(function (r) {
      if (r) r.querySelectorAll('[data-phase="' + i + '"] [data-log]').forEach(function (b) { out.push(b); });
    });
    return out;
  }
  function statesOf(tr) {
    return STEPS.map(function (s, i) {
      var bs = partsOf(tr, i).filter(function (b) { return b.getAttribute('data-log') !== 'visitType'; });
      var need = bs.filter(function (b) { return b.hasAttribute('data-need'); }), some = bs.some(function (b) { return b.value; });
      return (need.length ? need.every(function (b) { return b.value; }) : some) ? 'done' : some ? 'part' : '';
    });
  }
  function drawList() {
    if (!list) return;
    list.querySelectorAll('[data-visit]').forEach(function (card) {
      var tr = rowById(card.getAttribute('data-visit'));
      if (!tr) return;
      var states = statesOf(tr), state = card.querySelector('.vstate');
      var st = tr.querySelector('.ecw-sent') ? ['Note in eCW', 'sent'] : states.every(function (x) { return !x; }) ? ['Not started', '']
        : STEPS.every(function (x, i) { return !x.need || states[i] === 'done'; }) ? ['Finished', 'fin'] : ['In progress', 'going'];
      card.querySelectorAll('.vsteps i').forEach(function (c, i) { c.className = states[i]; });
      state.textContent = st[0]; state.className = 'tag vstate ' + st[1];
      var iv = tr.querySelector('[data-log=visitType]').value;
      if (iv && iv !== '__other') card.querySelector('.viv b').textContent = iv;
    });
  }
  function setView(v) {
    main.classList.toggle('v-sheet', v === 'sheet');
    if (seg) seg.querySelectorAll('[data-view]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === (v === 'sheet' ? 'sheet' : 'steps'))); });
  }
  function chosenView() { try { return window.localStorage.getItem('logView') === 'sheet' ? 'sheet' : 'steps'; } catch (e) { return 'steps'; } }
  setView(chosenView());
  if (seg) seg.addEventListener('click', function (e) {
    var b = e.target.closest('[data-view]');
    if (!b) return;
    leaveOne();
    try { window.localStorage.setItem('logView', b.getAttribute('data-view')); } catch (err) {}
    setView(b.getAttribute('data-view'));
  });
  function clock(v) { // a time is read back with AM or PM, as it is typed
    var m = /^(\\d\\d):(\\d\\d)$/.exec(v);
    return m ? (Number(m[1]) % 12 || 12) + ':' + m[2] + (Number(m[1]) < 12 ? ' AM' : ' PM') : v;
  }
  // Small line drawings, for the step screens (drawn here: the page takes no pictures from elsewhere).
  var ICONS = {
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    bag: '<path d="M9 2.5h6M12 2.5V5"/><rect x="6.5" y="5" width="11" height="12.5" rx="3"/><path d="M9.5 10h5M12 17.5V22"/>',
    pulse: '<path d="M2.5 12.5h4l2.5-7 4 13.5 2.6-8.5 1.4 2H21.5"/>',
    needle: '<path d="M14.5 3.5l6 6M17.5 6.5l-9.8 9.8a2 2 0 01-1.4.6H4.5v-1.8a2 2 0 01.6-1.4l9.8-9.8M10.5 9l2 2M8 11.5l2 2M4.5 19.5l-2 2"/>',
    ticks: '<path d="M4 7l1.8 1.8L9 5.5M4 16l1.8 1.8L9 14.5M12.5 7.5H20M12.5 16.5H20"/>',
    drop: '<path d="M12 3.2s6 6.6 6 11.1a6 6 0 01-12 0c0-4.5 6-11.1 6-11.1z"/>',
    clip: '<rect x="5.5" y="4.5" width="13" height="16.5" rx="2"/><path d="M9 4.5V3h6v1.5M9 10.5h6M9 14.5h6"/>',
    gauge: '<path d="M4.6 17.5a8.5 8.5 0 1114.8 0"/><path d="M12 13.5l3.6-4.6"/><circle cx="12" cy="13.5" r="1.1"/>',
    heart: '<path d="M12 20.2S4.5 15.6 4.5 9.8A4 4 0 0112 7.6a4 4 0 017.5 2.2c0 5.8-7.5 10.4-7.5 10.4z"/><path d="M7.5 12.5h2.2l1.3-2.5 1.8 4.5 1.2-2h2.5"/>',
    lungs: '<path d="M12 3.5v8.2M12 11.7c-1 .1-1.9.8-2.6 2M12 11.7c1 .1 1.9.8 2.6 2"/><path d="M9.4 8.3C6.4 9.6 4 13.200 4 17.200c0 1.800.9 2.600 2.200 2.600 2.100 0 3.800-1.300 3.800-3.800V9.400c0-.7-.300-1.100-.600-1.100zM14.600 8.300c3 1.300 5.400 4.900 5.400 8.900 0 1.800-.9 2.600-2.200 2.600-2.100 0-3.800-1.300-3.800-3.800V9.400c0-.7.300-1.100.600-1.100z"/>',
    thermo: '<path d="M10 4.500a2 2 0 014 0v9.300a4.200 4.200 0 11-4 0z"/><path d="M12 9.500v7"/><path d="M17 5.500h2.500M17 8.500h1.500"/>',
    wind: '<path d="M3 9h10.500a2.700 2.700 0 10-2.700-2.700M3 13h15a2.700 2.700 0 11-2.700 2.700M3 17h6.500"/>',
    pin: '<path d="M12 21s-6.500-5.600-6.500-10.500a6.500 6.500 0 0113 0C18.500 15.400 12 21 12 21z"/><circle cx="12" cy="10.500" r="2.200"/>',
    user: '<circle cx="12" cy="8" r="3.600"/><path d="M4.800 20c.9-3.800 3.900-5.700 7.200-5.700s6.300 1.900 7.200 5.700"/>',
    userx: '<circle cx="10" cy="8" r="3.600"/><path d="M3 20c.8-3.800 3.700-5.700 7-5.700 1.300 0 2.500.3 3.600.9M16.500 15.500l4.500 4.500M21 15.500L16.500 20"/>',
    note: '<path d="M5 19.500l.700-3.700L16.300 5.200a2 2 0 012.800 0l.2.2a2 2 0 010 2.800L8.700 18.800z"/><path d="M14.500 7l3 3"/>',
    hash: '<path d="M9 4L7.500 20M16.500 4L15 20M4.500 9h16M3.500 15h16"/>',
    plus: '<circle cx="12" cy="12" r="8.500"/><path d="M12 8v8M8 12h8"/>',
    pill: '<rect x="3.200" y="8.200" width="17.600" height="7.600" rx="3.800" transform="rotate(-45 12 12)"/><path d="M9.300 9.300l5.400 5.400"/>',
    cloud: '<path d="M7 18.500a4.200 4.200 0 01-.600-8.400 5.800 5.800 0 0111.200 1.400 3.600 3.600 0 01-.600 7z"/><path d="M9.300 13.800l2 2 3.600-3.800"/>',
    okc: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.3 12.3l3.1 3.1 6.3-6.8" stroke="#fff" stroke-width="2.2"/>',
    info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5.500"/><circle cx="12" cy="7.800" r=".6" fill="currentColor"/>',
    cal: '<rect x="4" y="5.500" width="16" height="14.500" rx="2"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4M12 12.800v4.400M9.800 15h4.400"/>',
    shield: '<path d="M12 3l7 2.600v5.600c0 4.300-2.900 7.900-7 9.300-4.100-1.400-7-5-7-9.300V5.600z"/><path d="M9 12l2.200 2.200L15.200 10"/>',
    alert: '<path d="M12 4.200l8.800 15.300H3.200z"/><path d="M12 10v4.500"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  };
  function ic(name) {
    var x = el('span', 'ic');
    x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
    return x;
  }
  // The drawing beside what each box asks.
  var ASK_ICON = { visitType: 'bag', vitals: 'gauge', hr: 'heart', rr: 'lungs', temp: 'thermo', o2: 'drop', ivLocation: 'pin', ivStart: 'clock', ivInitials: 'user', portFlushed: 'check',
    nadMg: 'drop', pushCount: 'hash', pushes: 'needle', piggyCount: 'hash', piggybacks: 'bag', addOns: 'plus', rocephinDose: 'drop', rocephinTime: 'clock', pushNotes: 'note',
    glutGrams: 'drop', glutStart: 'clock', glutStop: 'clock', pullTime: 'clock', pullInitials: 'user', notes: 'note', ivStop: 'bag', oxygenStart: 'wind', oxygenStop: 'wind' };
  var SHORT = { pushCount: 'How many', piggyCount: 'How many' }; // beside "Pushes given" and "Piggybacks given", that says it
  var HINTS = { ivStop: 'Left blank: the glutathione start, or the pull time.', glutStop: 'Left blank: the pull time.' };
  // Blood pressure in two boxes, kept in the sheet's one ("120/80"). Only for a value that is two numbers, or none.
  function twoBoxes(td, real, who) {
    if (real.value && !/^\\d{2,3}\\/\\d{2,3}$/.test(real.value.trim())) return;
    var wrap2 = el('div', 'bp2'), boxes2 = ['Systolic', 'Diastolic'].map(function (name) {
      var u = el('span', 'u'), input = el('input');
      input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 3; input.placeholder = name; input.autocomplete = 'off';
      input.setAttribute('aria-label', name + ' blood pressure, ' + who);
      u.appendChild(input); u.appendChild(el('i', '', 'mmHg'));
      return input;
    });
    wrap2.appendChild(boxes2[0].parentNode); wrap2.appendChild(el('b', '', '/')); wrap2.appendChild(boxes2[1].parentNode);
    function fill() { var parts = real.value.split('/'); boxes2[0].value = parts[0] || ''; boxes2[1].value = parts[1] || ''; }
    function take() {
      var a = boxes2[0].value, b = boxes2[1].value, value = a && b ? a + '/' + b : !a && !b ? '' : null;
      if (value === null || value === real.value) return false;
      real.value = value;
      return true;
    }
    boxes2.forEach(function (input, n) {
      input.addEventListener('input', function (e) {
        e.stopPropagation();
        var slash = /\\//.test(input.value);
        input.value = input.value.replace(/\\D/g, '');
        if (n === 0 && (slash || input.value.length === 3)) boxes2[1].focus();
        if (take()) { clearTimeout(timers.get(real)); timers.set(real, setTimeout(function () { save(real); }, 900)); say('Saving…'); }
      });
      input.addEventListener('blur', function () { setTimeout(function () { if (boxes2.indexOf(document.activeElement) < 0) { take(); save(real); } }, 0); });
    });
    fill();
    real.bp = boxes2; real.bpFill = fill;
    td.classList.add('two'); td.appendChild(wrap2);
  }
  // Where the IV went in: pressed on a drawing of the patient, seen from the front, with arms out. Each place of both
  // arms is marked off and named under it; the port is on the chest. Beside the drawing: which place is selected, and
  // the other kinds of access (Port, PICC, "Other…"). The value is kept in the sheet's own list.
  var HAND = 'M85 80L79 79.4L71.8 66Q70.2 62.6 67 63.8Q64.2 65.1 65.3 68L68.5 76.6L36 71.8Q32 71.2 31.5 74.2Q31.3 77 35 77.4L54 81.2L30.5 79.8Q26.2 79.6 26 82.8Q26 85.8 30 85.8L54 86.2L31.5 88.6Q27.6 89 27.8 91.8Q28.2 94.6 32 94.2L55 91.4L37.5 96Q33.9 96.8 34.5 99.4Q35.3 102 38.9 101.2L59 96.9Q72 98.6 85 96Z';
  var ARM = [ // the patient's right arm, as drawn (on our left): the place, its shapes, where its name goes, its middle's height, its name, how far it reaches, where its tick goes
    ['upper arm', '<path class="shape" d="M300 72L238 74.3L238 98.8L300 100Z"/>', 266, 86.3, 'Upper arm', 238, 300, 269], // its name keeps clear of the chest
    ['AC', '<path class="shape" d="M238 74.3L195 75.9L195 98L238 98.8Z"/>', 216.5, 86.8, 'AC', 195, 238],
    ['forearm', '<path class="shape" d="M195 75.9L131 78.3L131 96.9L195 98Z"/>', 163, 87.3, 'Forearm', 131, 195],
    ['wrist', '<path class="shape" d="M131 78.3L85 80L85 96L131 96.9Z"/>', 108, 87.8, 'Wrist', 85, 131],
    ['hand', '<path class="shape" d="' + HAND + '"/>', 55, 88.4, 'Hand', 20, 85, 70],
  ];
  function siteFigure() {
    function zone(value, z, mirror) {
      var x = mirror ? 700 - z[2] : z[2], tick = z[7] ? (mirror ? 700 - z[7] : z[7]) : x;
      return '<g class="zone" data-site="' + value + '" tabindex="0" role="button" aria-label="' + value + '">'
        + (mirror ? '<g transform="translate(700 0) scale(-1 1)">' + z[1] + '</g>' : z[1])
        + '<path class="ok" d="M' + (tick - 6) + ' ' + (z[3] + 0.5) + 'l4.2 4.2 7.8-8.6"/>'
        + '<path class="tk" d="M' + x + ' 105v12"/><text class="zl" x="' + x + '" y="134" font-size="13.5" text-anchor="middle">' + z[4] + '</text>'
        + '<rect class="hit" x="' + (mirror ? 700 - z[6] : z[5]) + '" y="62" width="' + (z[6] - z[5]) + '" height="82"/></g>';
    }
    var out = '<path class="body" d="M339 50C339 58 334 63 322 66C313 68 305 70 300 72L300 100C306 130 310 165 312 200L388 200C390 165 394 130 400 100L400 72C395 70 387 68 378 66C366 63 361 58 361 50Z"/><circle class="body" cx="350" cy="28" r="24"/>'
      + '<text class="zt" x="180" y="46" font-size="12.5" text-anchor="middle">RIGHT ARM</text><text class="zt" x="520" y="46" font-size="12.5" text-anchor="middle">LEFT ARM</text>';
    ARM.forEach(function (z) { out += zone('R ' + z[0], z, false) + zone('L ' + z[0], z, true); });
    out += '<g class="zone port" data-site="Port" tabindex="0" role="button" aria-label="Port"><circle class="shape" cx="332" cy="94" r="7.5"/><path class="ok" d="M328.3 94.3l2.6 2.6 4.8-5.4"/><text class="zl" x="345" y="98.8" font-size="14">Port</text><rect class="hit" x="320" y="80" width="62" height="28"/></g>';
    return '<svg viewBox="14 2 672 144" role="group" aria-label="The patient, seen from the front">' + out + '</svg>';
  }
  function sitePicker(td, list2, who) {
    var box2 = el('div', 'sites'), figure = el('div', 'figure'), more = el('div', 'more'), now = el('div', 'site-now'), kinds = el('div', 'tiles'), tiles = [];
    box2.setAttribute('role', 'group'); box2.setAttribute('aria-label', 'IV location, ' + who);
    figure.innerHTML = siteFigure();
    function choose(value) {
      if (value === '__other') return other(list2);
      var next = list2.value === value ? '' : value; // pressed again, it is taken back
      set(list2, next); list2.was = next; save(list2);
    }
    function tile(value, text) {
      var b = button2(text || value, function () { choose(value); });
      b.setAttribute('data-site', value);
      kinds.appendChild(b); tiles.push(b);
      return b;
    }
    var zones = Array.prototype.slice.call(figure.querySelectorAll('.zone')), drawn2 = zones.map(function (z) { return z.getAttribute('data-site'); });
    figure.addEventListener('click', function (e) { var z = e.target.closest('.zone'); if (z) choose(z.getAttribute('data-site')); });
    figure.addEventListener('keydown', function (e) { var z = e.target.closest('.zone'); if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(z.getAttribute('data-site')); } });
    // On a narrow screen the drawing would be too small to press: there, each place is a box with its name.
    [['Right arm', 'R '], ['Left arm', 'L ']].forEach(function (g) {
      kinds.appendChild(el('span', 'grp narrow', g[0]));
      ARM.forEach(function (z) { tile(g[1] + z[0]).classList.add('narrow'); });
    });
    kinds.appendChild(el('span', 'kinds-title small muted', 'Other access types'));
    // What is not an arm, and whatever else the list holds.
    Array.prototype.map.call(list2.options, function (o) { return o.value; }).filter(function (v) { return v && v !== '__other' && (v === 'Port' || drawn2.indexOf(v) < 0); }).forEach(function (v) { tile(v); });
    var typed = tile('__other', 'Other…');
    function inWords(v) { var m = /^([RL]) (.+)$/.exec(v); return m ? (m[1] === 'R' ? 'Right ' : 'Left ') + m[2] : v; }
    function fillSites() {
      var value = list2.value, known = false;
      zones.concat(tiles).forEach(function (x) { var on = x !== typed && x.getAttribute('data-site') === value; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); known = known || on; });
      typed.classList.toggle('on', !!value && !known);
      typed.textContent = value && !known ? 'Other: ' + value : 'Other…';
      now.textContent = '';
      now.appendChild(el('span', 'small muted', 'Selected site'));
      var line = el('div', value ? 'picked' : 'picked none', value ? '' : 'None yet');
      if (value) { line.appendChild(ic('okc')); line.appendChild(el('strong', '', inWords(value))); }
      now.appendChild(line);
    }
    fillSites();
    list2.tiles = zones.concat(tiles); list2.siteFill = fillSites;
    more.appendChild(now); more.appendChild(kinds);
    box2.appendChild(figure); box2.appendChild(more);
    td.classList.add('picked');
    td.appendChild(el('div', 'hint site-hint', 'Select a site on the diagram or choose another access type.'));
    td.appendChild(box2);
  }
  function leaveOne() {
    if (!oneRow) return null;
    var was = oneRow, ui = oneUi, more = was.nextElementSibling;
    oneRow = null; oneUi = null;
    table.classList.remove('one'); wrap.classList.remove('one'); main.classList.remove('v-one'); document.body.classList.remove('v-one'); was.classList.remove('on'); table.removeAttribute('data-at');
    table.querySelectorAll('.off-step').forEach(function (x) { x.classList.remove('off-step'); });
    was.querySelectorAll('details.multi[open]').forEach(function (d) { d.open = false; });
    openMore(more, false);
    // What was added for the step screens goes: the sheet is as it was.
    ui.home.insertBefore(undo, ui.homeBefore); ui.home.insertBefore(status, ui.homeBefore);
    [was, more].forEach(function (r) {
      r.querySelectorAll('.ask,.hint,.bp2,.sites,.opt-head').forEach(function (x) { x.remove(); });
      r.querySelectorAll('td.two,td.picked').forEach(function (td) { td.classList.remove('two', 'picked'); });
      r.querySelectorAll('[data-log]').forEach(function (b) { b.bp = null; b.bpFill = null; b.tiles = null; b.siteFill = null; });
      r.querySelectorAll('.fld.tog select[data-log]').forEach(paint); // the sheet's tick says what was chosen here
    });
    ui.texts.forEach(function (t) { t[0][t[1]] = t[2]; });
    ui.all.forEach(function (x) { x.remove(); });
    drawList();
    return was;
  }
  function closeOne() {
    var was = leaveOne();
    if (!was) return null;
    var card = !main.classList.contains('v-sheet') && cardOf(was);
    if (card) { card.scrollIntoView({ block: 'center' }); quiet(card); }
    else { was.scrollIntoView({ block: 'center' }); quiet(was.querySelector('[data-open]')); }
    return was;
  }
  // The steps at the top: which one is on screen and how far each one is. And whose visit it is.
  var RX = { green: ['active', 'Valid Rx'], yellow: ['expiring', 'Rx needs attention'], red: ['expired', 'No valid Rx'] };
  function paintSteps() {
    var tr = oneRow, ui = oneUi, states = statesOf(tr), sent = !!tr.querySelector('.ecw-sent');
    ui.pills.forEach(function (b, i) {
      var st = i === REVIEW ? (sent ? 'done' : '') : states[i];
      b.className = 'pill' + (st ? ' ' + st : '') + (i === oneAt ? ' on' : '');
      if (i === oneAt) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.firstChild.textContent = st === 'done' && i !== oneAt ? '✓' : String(i + 1);
    });
    ui.iv.textContent = tr.querySelector('[data-log=visitType]').value;
    // At the review, sending to eCW is the one marked action while the note is still to send; leaving says what it does.
    var go = tr.querySelector('[data-send]'), toSend = oneAt === REVIEW && !!go && (!go.hidden || !!tr.querySelector('.ecw-ask')) && !sent;
    if (oneAt === REVIEW) ui.next.textContent = toSend ? 'Close without sending' : 'Done · all patients ›';
    ui.next.classList.toggle('primary', !toSend);
    // Left as it is, "how many" is the number chosen beside it: the list says so.
    [['pushCount', 'pushes'], ['piggyCount', 'piggybacks']].forEach(function (pair) {
      var many = tr.querySelector('[data-log=' + pair[0] + ']'), chosen = tr.querySelector('td.f-' + pair[1] + ' .choices');
      if (many && chosen && many.options[0] && many.options[0].value === '') many.options[0].textContent = String(chosen.querySelectorAll('input:checked').length);
    });
    // Whether the prescription is valid, in a word, as on the other pages; the reason is said once, with the IV, on the first step.
    var card = cardOf(tr), said = card && card.querySelector('.vrx'), text = said ? said.textContent.trim() : '';
    var level = ['green', 'yellow', 'red'].filter(function (l) { return tr.classList.contains('is-' + l); })[0];
    ui.rx.className = 'tag rx ' + (level ? RX[level][0] : 'none');
    ui.rx.textContent = level ? RX[level][1] : text;
    ui.rx.title = text;
    ui.rx.hidden = !ui.rx.textContent;
  }
  // The last screen: what was recorded, step by step, with what is still empty in red.
  function drawReview() {
    var tr = oneRow, box = oneUi.review, missing = 0;
    box.textContent = '';
    var sum = el('p', 'sum');
    box.appendChild(sum);
    STEPS.forEach(function (s, i) {
      var sec = el('section'), head = el('h4', '', (i + 1) + '. ' + s.title), dl = el('dl');
      head.appendChild(button2('Change', function () { showStep(i); }, 'link small'));
      partsOf(tr, i).forEach(function (b) {
        var value = b.value, usual = b.getAttribute('data-usual') || '', need = b.hasAttribute('data-need');
        if (!value && !usual && !need) return;
        var dd = el('dd', '', value || usual ? clock(value || usual) : 'Not filled in');
        if (!value && usual) dd.appendChild(el('span', 'muted', b.getAttribute('data-from') === 'notes' ? ' · as in the notes' : ' · as in the recipe'));
        if (!value && !usual) { dd.className = 'miss'; missing++; }
        var cell = b.closest('.fld') || b.closest('td');
        dl.appendChild(el('dt', '', (cell && cell.getAttribute('data-ask')) || (b.getAttribute('aria-label') || '').split(', ')[0]));
        dl.appendChild(dd);
      });
      if (!dl.children.length) dl.appendChild(el('dd', 'muted none', 'Nothing recorded'));
      sec.appendChild(head); sec.appendChild(dl); box.appendChild(sec);
    });
    sum.textContent = missing ? '⚠ ' + missing + (missing === 1 ? ' box is' : ' boxes are') + ' still empty (in red). Press “Change” beside it to fill it in.' : '✓ Everything a visit always needs is filled in.';
    sum.className = 'sum ' + (missing ? 'reason red' : 'ok');
    if (!tr.querySelector('[data-ecw]')) box.appendChild(el('p', 'sum muted', 'It is all saved in IV Schedule. This visit’s note is written in eCW by hand: nothing is sent from here.'));
  }
  function showStep(i) {
    var tr = oneRow, more = tr.nextElementSibling, ui = oneUi, on = String(i), last = i === REVIEW;
    oneAt = i;
    table.setAttribute('data-at', on);
    Array.prototype.forEach.call(tr.children, function (td) { td.classList.toggle('off-step', td.getAttribute('data-phase') !== on); });
    more.querySelectorAll('[data-phase]').forEach(function (f) { f.classList.toggle('off-step', f.getAttribute('data-phase') !== on); });
    more.querySelectorAll('.panel > :not(.panel-head):not(.opt-head)').forEach(function (part) { part.classList.toggle('off-step', !part.querySelector('[data-phase]:not(.off-step)')); });
    more.classList.toggle('off-step', !more.querySelector('.panel > :not(.panel-head):not(.opt-head):not(.off-step)'));
    tr.querySelectorAll('details.multi').forEach(function (d) { d.open = !d.closest('td').classList.contains('off-step'); });
    ui.title.textContent = last ? 'Review & send' : STEPS[i].title;
    ui.lead.textContent = last ? 'Read it over before you finish. To correct something, press “Change” beside its step.' : STEPS[i].lead;
    ui.icon.replaceChildren(ic(last ? 'clip' : STEPS[i].icon).firstChild);
    ui.review.hidden = !last;
    if (last) drawReview();
    ui.back.disabled = i === 0;
    ui.next.textContent = (i < REVIEW - 1 ? 'Continue to ' + STEPS[i + 1].go : i === REVIEW - 1 ? 'Continue to review' : 'Done · all patients') + ' ›';
    paintSteps();
    var first = !last && partsOf(tr, i).filter(function (b) { return b.hasAttribute('data-need') && !b.value; })[0];
    if (first && !first.tiles) (first.bp ? first.bp[0] : first.clock || first).focus(); else ui.title.focus();
    if (ui.all[0].getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }
  // Where to pick a visit up again: its first step that is not done. A step that never needs anything is passed over
  // once a later one was begun. With every step done, the review.
  function firstOpen(tr) {
    var states = statesOf(tr);
    for (var i = 0; i < STEPS.length; i++) if (states[i] !== 'done' && (STEPS[i].need || !states.slice(i + 1).some(Boolean))) return i;
    return REVIEW;
  }
  function openOne(tr, at) {
    leaveOne(); shut();
    var all = dataRows(), n = all.indexOf(tr), more = tr.nextElementSibling, who = tr.querySelector('[data-open]').textContent.trim();
    oneRow = tr; table.classList.add('one'); wrap.classList.add('one'); main.classList.add('v-one'); document.body.classList.add('v-one'); tr.classList.add('on'); openMore(more, true);
    // Who it is: a card like the site's others, with the patient's name as the page's title, the time and the IV, whether
    // the prescription is valid, and the way to the other patients. Its buttons are the site's own.
    var words = who.indexOf(',') > 0 ? [who.split(',')[1], who.split(',')[0]] : who.split(/\\s+/);
    var initials = words.map(function (w) { return (w.trim().charAt(0) || '').toUpperCase(); }).slice(0, 2).join('');
    var bar = el('div', 'one-bar no-print'), whom = el('div', 'whom'), l1 = el('div', 'l1'), l2 = el('div', 'l2'), rx = el('span', 'tag rx'), iv = el('span');
    l1.appendChild(el('h2', '', who)); l1.appendChild(rx);
    l2.appendChild(ic('clock')); l2.appendChild(el('span', '', tr.children[2].textContent.trim())); l2.appendChild(el('span', 'dot', '·')); l2.appendChild(ic('bag')); l2.appendChild(iv);
    whom.appendChild(l1); whom.appendChild(l2);
    var prev = button2('‹', n > 0 && function () { openOne(all[n - 1]); }), next1 = button2('›', n < all.length - 1 && function () { openOne(all[n + 1]); });
    prev.setAttribute('aria-label', 'Previous patient'); prev.title = 'Previous patient'; next1.setAttribute('aria-label', 'Next patient'); next1.title = 'Next patient';
    bar.appendChild(button2('‹ All patients', closeOne)); bar.appendChild(el('span', 'avatar', initials));
    bar.appendChild(whom); bar.appendChild(el('span', 'place small muted', 'Patient ' + (n + 1) + ' of ' + all.length)); bar.appendChild(prev); bar.appendChild(next1);
    var nav = el('ol', 'stepper no-print'), pills = [];
    STEPS.map(function (s) { return s.name; }).concat(['Review & send']).forEach(function (name, i) {
      var li = el('li'), b = button2('', function () { showStep(i); }, 'pill');
      b.appendChild(el('span', 'num', String(i + 1))); b.appendChild(el('span', 'lbl', name));
      li.appendChild(b); nav.appendChild(li); pills.push(b);
    });
    // The step's card: its title, as the Daily schedule's columns have theirs, with where saving stands; its boxes (the
    // table's own); its buttons.
    var head = el('div', 'step-head'), icon = ic('pulse'), title = el('h3'), lead = el('p', 'small muted'), saved = el('div', 'saved no-print');
    title.tabIndex = -1;
    var home = status.parentNode, homeBefore = status.nextSibling;
    saved.appendChild(ic('cloud')); saved.appendChild(status); saved.appendChild(undo);
    head.appendChild(icon); head.appendChild(title); head.appendChild(lead); head.appendChild(saved);
    var review = el('div', 'review'), foot = el('div', 'step-foot no-print');
    var back = button2('‹ Back', function () { showStep(oneAt - 1); });
    var next = button2('', function () { if (oneAt < REVIEW) showStep(oneAt + 1); else closeOne(); }, 'primary next');
    var gone = button2('No-show or cancelled', function () { noShow(tr.getAttribute('data-row'), '1', gone); }, 'link gone');
    gone.title = 'The visit did not take place: it leaves the list, and can be put back.';
    foot.appendChild(back); foot.appendChild(gone); foot.appendChild(el('span', 'grow')); foot.appendChild(next);
    var info = el('div', 'one-info no-print');
    info.appendChild(el('span', '', 'Changes are saved in IV Schedule until you send to eCW.')); info.appendChild(el('span', 'grow'));
    info.appendChild(button2('Add an appointment', function () {
      closeOne();
      var add = main.querySelector('details.card');
      if (add) { add.open = true; add.scrollIntoView({ block: 'center' }); var f = add.querySelector('input:not([type=hidden])'); if (f) f.focus(); }
    }, 'link'));
    wrap.insertBefore(bar, table); wrap.insertBefore(nav, table); wrap.insertBefore(head, table); wrap.insertBefore(review, table); wrap.appendChild(foot); wrap.appendChild(info);
    // What each box asks, in plain words with its drawing, above it; what is asked only when it applies has its own heading.
    var texts = [];
    [tr, more].forEach(function (r) {
      r.querySelectorAll('[data-ask]').forEach(function (cell) {
        var b = cell.querySelector('[data-log]'), key = b ? b.getAttribute('data-log') : 'valid';
        var ask = el('div', 'ask');
        ask.appendChild(ic(ASK_ICON[key] || 'shield')); ask.appendChild(el('span', '', SHORT[key] || cell.getAttribute('data-ask')));
        cell.insertBefore(ask, cell.firstChild);
        if (HINTS[key]) cell.appendChild(el('div', 'hint', HINTS[key]));
        if (key === 'vitals') twoBoxes(cell, b, who);
        if (key === 'ivLocation') sitePicker(cell, b, who);
      });
      r.querySelectorAll('select[data-log]').forEach(function (list2) {
        var none = list2.options[0];
        if (none && none.value === '' && !none.textContent) { texts.push([none, 'textContent', '']); none.textContent = list2.closest('.tog') ? 'No change' : 'Select…'; }
      });
      r.querySelectorAll('textarea[data-log]').forEach(function (area) { texts.push([area, 'placeholder', area.placeholder]); area.placeholder = 'Add optional notes'; });
      r.querySelectorAll('.clock-in').forEach(function (t) { texts.push([t, 'placeholder', t.placeholder]); t.placeholder = 'Type it, e.g. 805'; });
    });
    var panel = more.querySelector('.panel'), opt = el('div', 'opt-head');
    opt.appendChild(el('strong', '', 'Additional details')); opt.appendChild(el('span', 'tag pending', 'Optional'));
    panel.insertBefore(opt, panel.firstChild);
    oneUi = { all: [bar, nav, head, review, foot, info], pills: pills, title: title, lead: lead, icon: icon, review: review, back: back, next: next, rx: rx, iv: iv, home: home, homeBefore: homeBefore, texts: texts };
    showStep(typeof at === 'number' ? at : firstOpen(tr));
    window.scrollTo(0, 0);
  }
  // A question asked in a box over the page (the page's own, not the browser's). "Cancel", Escape or a press outside
  // leaves everything as it is.
  function ask(title, text, yes, then) {
    var box = el('dialog', 'askbox'), acts = el('div', 'acts');
    var no = button2('Cancel', function () { box.close(); });
    box.appendChild(el('h3', '', title)); box.appendChild(el('p', '', text));
    acts.appendChild(no); acts.appendChild(button2(yes, function () { box.close(); then(); }, 'primary'));
    box.appendChild(acts);
    box.addEventListener('close', function () { box.remove(); });
    box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
    document.body.appendChild(box);
    if (box.showModal) box.showModal(); else box.setAttribute('open', '');
    no.focus();
  }
  // "No-show or cancelled" (asked first), and "Put back": the visit leaves the day's list, or returns to it. The day is shown again as it now is.
  function noShow(id, on, b, sure) {
    if (pending().length || busy) return say('Wait until everything is saved, then try again.', true);
    if (on === '1' && !sure) {
      var whose = rowById(id), who = whose ? whose.querySelector('[data-open]').textContent.trim() : 'This patient';
      return ask('Are you sure?', who + ' will be marked as a no-show or cancelled visit and leave the day’s list. What was typed is kept, and the visit can be put back.', 'Yes, mark it', function () { noShow(id, on, b, true); });
    }
    b.disabled = true;
    fetch('/log/noshow', { method: 'POST', body: new URLSearchParams({ id: id, on: on }) }).then(function (r) {
      if (!r.ok) throw new Error();
      if (days) days.forget();
      window.location.reload();
    }).catch(function () { b.disabled = false; say('NOT changed. Please try again.', true); });
  }
  if (list) list.addEventListener('click', function (e) {
    var put = e.target.closest('[data-noshow]');
    if (put) return noShow(put.closest('[data-gone]').getAttribute('data-gone'), '0', put);
    var card = e.target.closest('[data-visit]'), tr = card && rowById(card.getAttribute('data-visit'));
    if (tr) openOne(tr);
  });
  count();
  function keys(e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return; // a question is open: Escape answers it
    if (!oneRow && table.querySelector('details.multi[open]')) return shut();
    if (oneRow && !e.target.closest('.other')) closeOne();
  }
  document.addEventListener('keydown', keys);
  table.addEventListener('click', function (e) {
    var s = e.target.closest('[data-send]');
    if (s) return send(s);
    var one = e.target.closest('[data-open]');
    if (one) return openOne(one.closest('tr'));
    var listed = e.target.closest('[data-multi-done]');
    if (listed) { var d = listed.closest('details'); d.open = false; return d.querySelector('summary').focus(); }
    // "No-show or cancelled": the visit leaves the day's list, where it can be put back. The day is shown again as it now is.
    var ns = e.target.closest('[data-noshow]');
    if (ns) { var of = ns.closest('tr'); return noShow(of.getAttribute('data-of') || of.getAttribute('data-gone'), ns.getAttribute('data-noshow'), ns); }
    var m = e.target.closest('[data-more]');
    if (m) { var under = m.closest('tr').nextElementSibling; return openMore(under, under.hidden); }
    var c = e.target.closest('[data-close]');
    if (c) { var mine = c.closest('tr.more'); openMore(mine, false); return mine.previousElementSibling.querySelector('[data-more]').focus(); }
    var b = e.target.closest('[data-now]');
    if (!b) return;
    var box = b.closest('td,.fld').querySelector('input[type=time][data-log]');
    box.value = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    if (box.clockFill) box.clockFill(true);
    save(box);
  });
  function guard(e) { if (pending().length) { e.preventDefault(); e.returnValue = ''; } }
  window.addEventListener('beforeunload', guard);
  function refresh() {
    fetch('/log/values?date=' + table.getAttribute('data-date')).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      table.querySelectorAll('[data-row]').forEach(function (tr) {
        var row = d.rows[tr.getAttribute('data-row')], iv = tr.querySelector('[data-log=visitType]');
        if (row && !iv.saving && iv.value === row.visitType) light(tr, row.light);
        // What is missing stays on screen until the nurse sends again.
        var missing = tr.querySelector('.ecw-problems');
        if (row && row.note && missing && missing.hidden && !tr.sending) note(tr, row.note);
      });
      boxes().forEach(function (box) {
        var row = d.rows[rowOf(box)];
        // Never touch a box someone is typing in or that still has something to save.
        if (!row || box === document.activeElement || box.clock === document.activeElement || (box.bp && box.bp.indexOf(document.activeElement) >= 0) || box.saving || box.value.trim() !== box.getAttribute('data-saved')) return;
        var v = row[box.getAttribute('data-log')];
        if (v !== box.getAttribute('data-saved')) { set(box, v); box.setAttribute('data-saved', v); }
      });
      count();
    }).catch(function () {});
  }
  var poll = setInterval(function () { if (!document.hidden) refresh(); }, 20000);
  // ---- who else is here: each person's place shows in that person's colour, as in a shared spreadsheet ----
  // Every few seconds the page says which box it is in and hears where the others are. It also hears whether
  // anything on this day was saved since, and then shows it at once instead of at the next round.
  var people = document.getElementById('log-people'), day = table.getAttribute('data-date');
  var place = { row: '', field: '' }, lastSaved = null, marks = [], over = false;
  function whereIs(el) {
    var typing = el && el.closest && el.closest('.other'), multi = el && el.closest && el.closest('[data-multi]'), two = el && el.closest && el.closest('.bp2,.sites,.clock');
    var box = two ? two.parentNode.querySelector('[data-log]') : typing ? typing.previousElementSibling : multi ? multi.nextElementSibling : el && el.closest && el.closest('[data-log]');
    return box && table.contains(box) ? { row: rowOf(box), field: box.getAttribute('data-log') } : { row: '', field: '' };
  }
  function showPeople(others) {
    marks.forEach(function (m) { m.remove(); }); marks = [];
    table.querySelectorAll('.held').forEach(function (c) { c.classList.remove('held'); c.style.removeProperty('--who'); });
    people.textContent = '';
    others.forEach(function (o) {
      var chip = document.createElement('span');
      chip.className = 'person'; chip.style.setProperty('--who', o.color); chip.textContent = o.name; chip.title = o.name + ' has this day open';
      people.appendChild(chip);
      var box = null;
      if (o.row && o.field) boxes().forEach(function (b) { if (b.getAttribute('data-log') === o.field && rowOf(b) === o.row) box = b; });
      var theirs = o.row && rowById(o.row), card = theirs && cardOf(theirs);
      if (card) { var at = el('span', 'vwho', o.name + ' is here'); at.style.background = o.color; card.appendChild(at); marks.push(at); }
      if (!box) return;
      // In a part that is folded here, the mark goes on that row's name.
      var more = box.closest('tr.more');
      var cell = more && more.hidden ? more.previousElementSibling.querySelector('td.patient') : (box.closest('.fld') || box.closest('td'));
      var tag = document.createElement('span');
      tag.className = 'who'; tag.textContent = o.name; tag.style.background = o.color;
      cell.classList.add('held'); cell.style.setProperty('--who', o.color); cell.appendChild(tag); marks.push(tag);
    });
  }
  function tell(gone) {
    var body = new URLSearchParams({ date: day, row: place.row, field: place.field, gone: gone ? '1' : '' });
    if (gone) { if (navigator.sendBeacon) navigator.sendBeacon('/log/here', body); return; }
    fetch('/log/here', { method: 'POST', body: body }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || over) return;
      showPeople(d.others || []);
      if (lastSaved !== null && d.v !== lastSaved) refresh();
      lastSaved = d.v;
    }).catch(function () {});
  }
  function moved(el) {
    var now = whereIs(el);
    if (now.row === place.row && now.field === place.field) return;
    place = now; tell();
  }
  function seen() { tell(document.hidden); }
  table.addEventListener('focusin', function (e) { moved(e.target); });
  table.addEventListener('focusout', function () { setTimeout(function () { if (!over) moved(document.activeElement); }, 60); });
  document.addEventListener('visibilitychange', seen);
  var beat = setInterval(function () { if (!document.hidden) tell(); }, 2500);
  tell();
  return {
    refresh: refresh,
    stop: function () {
      leaveOne();
      over = true; tell(true);
      clearInterval(poll); clearInterval(beat); document.removeEventListener('visibilitychange', seen);
      document.removeEventListener('click', shut); document.removeEventListener('keydown', keys);
      timers.forEach(function (t) { clearTimeout(t); }); window.removeEventListener('beforeunload', guard);
    },
    // Before leaving this day: saves what is not saved yet, and answers whether everything is saved now.
    settle: function () {
      pending().forEach(function (b) { if (!b.saving) { b.classList.remove('unsaved'); save(b); } });
      return new Promise(function (done) {
        var looks = 0;
        (function look() {
          var left = pending();
          if (!left.length && !busy) return done(true);
          if (left.some(function (b) { return b.classList.contains('unsaved') && !b.saving; }) || ++looks > 100) return done(false);
          setTimeout(look, 80);
        })();
      });
    },
  };
}
var logPage = startLog();

// ---- changing day: only the page's contents are replaced, and the days on either side are fetched ahead ----
// The day buttons themselves stay in the page, so the one in use keeps the focus and a date being typed is not cut short.
var days = (function () {
  var main = document.querySelector('main'), nav = main && main.querySelector('[data-days]');
  if (!nav || !window.fetch || !window.DOMParser || !history.pushState) return null;
  var path = nav.getAttribute('data-path'), today = nav.getAttribute('data-today'), shown = nav.getAttribute('data-days');
  var input = nav.querySelector('input[type=date]'), note = nav.querySelector('[data-days-note]');
  var pages = new Map(), turn = 0, at = shown, timer = 0;
  var strip = document.createElement('div');
  strip.className = 'loading-strip no-print'; strip.hidden = true; document.body.appendChild(strip);
  var long = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  function url(date) { return path + '?date=' + date; }
  function add(date, n) { var d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  // The page of a day, as text. Kept in memory only, and for a minute at most; maxAge is how old a copy may be for this use.
  function fetched(date, maxAge) {
    var have = pages.get(date), now = Date.now();
    if (have && (!have.at || now - have.at < maxAge)) return have.promise;
    var entry = { at: 0 };
    entry.promise = fetch(url(date), { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok || r.redirected) throw { away: true }; // signed out, or not the page asked for
      return r.text();
    }).then(function (text) { entry.at = Date.now(); return text; });
    entry.promise.catch(function () { if (pages.get(date) === entry) pages.delete(date); });
    pages.forEach(function (e, d) { if (e.at && now - e.at > 60000) pages.delete(d); });
    pages.set(date, entry);
    return entry.promise;
  }
  // What says which day this is changes at once, before the day itself has arrived.
  function face(date) {
    var h = main.querySelector('.bar h2');
    if (h) {
      h.textContent = long.format(new Date(date + 'T00:00:00Z'));
      if (date === today) { var t = document.createElement('span'); t.className = 'muted small'; t.textContent = 'Today'; h.appendChild(document.createTextNode(' ')); h.appendChild(t); }
    }
    if (document.activeElement !== input) input.value = date;
    nav.querySelector('[data-day]').hidden = date === today;
  }
  function busy(on) {
    main.classList.toggle('changing', on); strip.hidden = !on;
    if (on) main.setAttribute('aria-busy', 'true'); else main.removeAttribute('aria-busy');
    Array.prototype.forEach.call(main.children, function (c) { if (c !== nav.parentNode) c.inert = on; });
  }
  // Empties live except for keep, then moves in what from holds, on the same side of keep as it was of marker.
  function refill(live, keep, from, marker) {
    Array.prototype.slice.call(live.childNodes).forEach(function (n) { if (n !== keep) live.removeChild(n); });
    var before = true;
    Array.prototype.slice.call(from.childNodes).forEach(function (n) {
      if (n === marker) { before = false; return; }
      live.insertBefore(document.adoptNode(n), before ? keep : null);
    });
  }
  function swap(text, date) {
    var doc = new DOMParser().parseFromString(text, 'text/html'), fresh = doc.querySelector('main'), nav2 = fresh && fresh.querySelector('[data-days]');
    var bar = nav.parentNode, bar2 = nav2 && nav2.parentNode;
    if (!nav2 || nav2.getAttribute('data-days') !== date || bar2.parentNode !== fresh) return false;
    // A page from a newer version of the site may not fit this one's script: it is loaded whole instead.
    if (doc.documentElement.getAttribute('data-version') !== document.documentElement.getAttribute('data-version')) return false;
    if (logPage) { logPage.stop(); logPage = null; }
    refill(main, bar, fresh, bar2);
    refill(bar, nav, bar2, nav2);
    bar.className = bar2.className;
    today = nav2.getAttribute('data-today');
    nav.setAttribute('data-days', date); nav.setAttribute('data-today', today);
    ['[data-step="-1"]', '[data-step="1"]', '[data-day]'].forEach(function (q) {
      var a = nav.querySelector(q), b = nav2.querySelector(q);
      a.setAttribute('href', b.getAttribute('href'));
      if (q === '[data-day]') { a.hidden = b.hidden; a.setAttribute('data-day', today); }
    });
    if (document.activeElement !== input) input.value = date;
    input.defaultValue = date;
    document.title = doc.title;
    shown = at = date;
    logPage = startLog();
    if (logPage) logPage.refresh(); // the copy may be some seconds old: what was typed since shows right away
    return true;
  }
  function stay(push, message) {
    at = shown; face(shown); busy(false); note.textContent = message || '';
    if (push === false) history.pushState({ day: shown }, '', url(shown)); // Back was pressed: the address goes back to the day still shown
  }
  function go(date, push) {
    if (!/^\\d{4}-\\d\\d-\\d\\d$/.test(date) || date < '2000' || isNaN(Date.parse(date))) return; // a year half typed
    var mine = ++turn;
    note.textContent = '';
    if (date === shown) return stay();
    at = date; face(date); busy(true);
    var page = fetched(date, 30000);
    page.catch(function () {});
    (logPage ? logPage.settle() : Promise.resolve(true)).then(function (saved) {
      if (mine !== turn) return;
      if (!saved) return stay(push); // the log says which box is not saved; this day stays
      return page.then(function (text) {
        if (mine !== turn) return;
        if (!swap(text, date)) return location.assign(url(date));
        if (push !== false) history.pushState({ day: date }, '', url(date));
        busy(false); ahead();
      }, function (why) {
        if (mine !== turn) return;
        if (why && why.away) return location.assign(url(date)); // the plain way shows the sign-in page, or what went wrong
        stay(push, 'No connection. The day was not changed.');
      });
    });
  }
  function ahead() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (document.hidden || (navigator.connection && navigator.connection.saveData)) return;
      var from = shown, quiet = function () {};
      fetched(add(from, 1), 30000).catch(quiet).then(function () { if (from === shown) return fetched(add(from, -1), 30000); }).catch(quiet);
    }, 300);
  }
  function aimed(e) {
    var a = e.target.closest && e.target.closest('a[data-step], a[data-day]');
    return a && nav.contains(a) ? (a.hasAttribute('data-step') ? add(at, Number(a.getAttribute('data-step'))) : today) : '';
  }
  nav.addEventListener('click', function (e) {
    var date = aimed(e);
    if (!date || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // "open in a new tab" stays the browser's
    e.preventDefault();
    go(date);
  });
  // A day about to be asked for (the pointer or the focus is on its button) is fetched before the click.
  function near(e) { var date = aimed(e); if (date && date !== shown) fetched(date, 10000).catch(function () {}); }
  nav.addEventListener('pointerover', near);
  nav.addEventListener('focusin', near);
  nav.addEventListener('submit', function (e) { e.preventDefault(); go(input.value); });
  window.addEventListener('popstate', function () { go(new URLSearchParams(location.search).get('date') || today, false); });
  ahead();
  return { pick: function (date) { if (date) go(date); }, forget: function () { pages.clear(); } };
})();
`;
