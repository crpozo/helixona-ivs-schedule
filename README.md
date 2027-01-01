# Helixona IV Schedule

A small website for tracking IV prescriptions and printing each day's IV appointments.

- **Prescriptions** – per patient: IV prescribed, date prescribed, expiration date, how many were
  prescribed, how many have been given, who prescribed it, remarks. Expired and soon-to-expire
  prescriptions are highlighted.
- **Daily schedule** – the day's appointments in three columns (IV 1, IV 2, IV 3) with a **Print**
  button. Each appointment shows which IV number the patient is on ("IV 4 of 10") and a warning when
  the prescription is expired, used up, or missing.
- **Visits without Rx** – the IV visits of the last weeks that no prescription covered on their day, one row per
  patient and IV, with what is on file and the renewal request in the row (below).
- **Morning sync** – a job that runs every day at 6:00 AM California time to pull the data from
  eClinicalWorks (eCW).


Every page follows one standard, set in `src/web/assets.mjs`: the black bar at the top is always there; the same
width and margins; page titles and the titles of cards in the heading type (Playfair), everything else in the text
type (Inter) at the same sizes; what a box asks in plain letters above it; one kind of button (gold for the one
that goes on), one kind of tag, one kind of card (the patients under their IV column look the same on the Daily
schedule and on the Treatment log). On a computer screen the whole site is drawn at 87.5% of its nominal sizes: at
full size the clinic found everything too large. Phones keep full-size text, and paper its own sizes. Every length
of the style sheet is sent as its nominal size times `--z` (`drawn`), which works alike in every browser.

## Treatment log

`/log` is where the nurses write down each IV visit. The day opens **step by step**: a list of its patients, each
a card under its IV column that says how far the visit is (vitals, IV start, given, glut, pull) and whether its
prescription is valid. A card opens that patient alone, with one step on screen at a time and only that step's
boxes, under what they ask in plain words:

1. **Vital signs** – the IV for the visit and whether its prescription is valid; blood pressure, heart rate,
   respirations, temperature, oxygen.
2. **IV start** – location, start time (“Now” takes the clock's), who started it, and the NAD when there is some.
3. **What was given** – the pushes and the piggybacks, already marked as the IV's own recipe gives them, add-ons
   (Rocephin's dose and time come beside them), notes.
4. **Glutathione** – grams and start time.
5. **Final pull** – pull time, who pulled it, notes.
6. **Review & send** – everything recorded, read back step by step, with what a visit always has and is still
   empty in red; “Change” beside a step goes to it. Here is “Send to eCW”, for a chart the robot may write in.

The patient's screen is a page like the others, under the site's top bar (the day's own bar makes room), and it
takes the rest of the window: the step's card reaches the foot of the window, with what is optional at its foot.
So a step is all in sight at once and nothing has to be scrolled; if a small window cannot hold a step, only its
boxes scroll. Where the IV went in is pressed on a drawing of the patient, seen from the front with the arms
out: each place of both arms is marked off and named under it, the port is on the chest, and the place chosen is
filled in with a tick; beside the drawing, the selected site in words and the other kinds of access (Port, PICC,
Other…). The value is the sheet's own list's. The drawing grows with the window up to a set size: its row takes the height the
step's other boxes leave, and the drawing sits in the middle of the room beside the selected site. On an upright tablet
the short boxes go two by two; on a phone everything comes one under the other, the steps are their numbers, and
the places are boxes with their names. At the top who it is, with the
initials, the time, the IV and whether the prescription is valid, and the way to the other patients; under it the
steps on one line; then the step's card, from its title, with where saving stands, to its buttons (“Back”,
“No-show or cancelled”, “Continue to …”). Blood pressure is typed in two boxes (systolic / diastolic) and kept
as one value; units are written inside the boxes; the pushes, piggybacks and add-ons are buttons to press.

**Times.** Every time that is typed on the site (the sheet, the steps, the form that adds an appointment) goes in
a plain box: “805” is 8:05, “230” is 2:30, “1030” is 10:30. It is written out as on a clock, never as military
time, with AM and PM as two tabs beside it: the one in force is marked, and a press on the other switches. Which
half of the day a time belongs to is worked out (the one that falls in the clinic's day; from 6 to 9 o'clock, the
one nearest the visit's own time), and an “a” or a “p” typed after the digits settles it; “1415” may be typed too,
and shows as 2:15 PM. “Now” stays while the box is empty; the arrow keys, and “−” and “+” where there is room, move
it a minute. The browser's own time box keeps the value (`HH:MM`) out of sight and is what prints (`readTime` and
`easyTime` in `src/web/assets.mjs`).

**On a narrow screen** the site's black bar is one line, and stays at the top like everywhere else: the pages and
the account are behind a menu button.

**A note that cannot be sent** (an IV whose eCW form is not known here yet, or a cash visit) says so from the
start, in the row and at the review, and has no “Send to eCW” button (`cannotSend` in `src/shared/ecw-note.mjs`). Which IVs can be sent: Mito Boost and Cellular Boost as written in the code, and the others by entries
kept privately (the `meta` record `ecwForms`), since they come from the clinic's recipe book (`docs/ecw-iv-note.md`).

**The review's two buttons.** “Send to eCW” has eCW's blue, like no other button of the site, and says beside it
what it does (it writes the visit's note into the chart). While a note is still to send, the button that leaves the
patient is a plain one that reads “Close without sending”; otherwise it is “Done · all patients”.

What is asked only when it applies (a change of hydration, a port flush, oxygen, mast cell medicines, an end time
that differs) is under the step it belongs to, as “Additional details · Optional”. The steps can be taken in any order from the row of pills at the
top, which tick themselves off; nothing blocks going on. A visit is picked up again at its first step that is not
done. The steps and what each asks for are `LOG_STEPS` in `src/shared/log.mjs`.

**Whole sheet**, one press away at the top (the choice is kept in that browser), is the same day as one table with
the columns of the staff's paper/sheet log (vitals, IV start, NAD, pushes, piggybacks, add-ons, glutathione, final
pull, notes); it is also what prints. Both show the same boxes: the step screens are that patient's row of the
sheet, laid out a step at a time. Rows come from the day's eCW schedule; each box saves by itself (`log` records,
keyed by the visit).
What the eCW note cannot go without is in the row; “Note details” under a row holds what is asked only when it
applies. What is typed stays here unless someone presses “Send to eCW” (below): that button, with where the note
stands, is at the end of the row itself, in sight without unfolding anything. The column is there only on a day
with a row whose note can be sent.

What the boxes ask, as the clinic set it on 2026-12-30:

- **Vitals**: blood pressure, heart rate, respirations, temperature and oxygen, side by side in the row. A note
  cannot be sent without the first three. Temperature and oxygen go in the note when they were taken and are not
  asked for when they were not: nobody should type a value that was not measured to get a note through. (Whether
  they become required is the clinic's call, still open.)
- **Visit type**: any IV the schedule has had lately can be chosen, the ones the patient has a valid prescription
  for first.
- **Pushes** and **Piggybacks**, each with its own two boxes: which ones were given, as ticks in the cell
  (“Which”), and how many (“#”, which follows the ticks). Pushes are the B vitamins; magnesium and carnitine are
  piggybacked. Left untouched, they are what the IV's own recipe gives and the box says “as in the recipe”: only
  what differs is recorded. The recipes are the clinic's own book's: it is confidential, so its lists are not in this
  repository but in the private `meta` record `recipeGiven` (`{ ivs: { [IV as the book names it]: { pushes,
  piggybacks } } }`, built from the book by a script kept with the book), which the site and the robot read
  (`useRecipeBook`). An IV the record does not have falls back to the short list in `src/shared/log.mjs`.
  **No time is asked for any of them**: one a minute, the first a minute after the IV starts, every push first and
  then what is piggybacked.
- **Notes** beside them is for anything else. Before the boxes of ticks existed staff wrote the names there (“Mag,
  Carni, B12, Leuco”) with the number in “#”: such a list is read as written (`givenInNotes`) and shows in the boxes
  as “as in the notes”, so nobody types those rows twice. Notes that say what was *not* given, or name anything not
  made out, are left alone and the recipe stands.
- **Add-Ons**: ticks in two groups, Pushes (Zofran 4 mg, its second dose, Toradol 30 mg) and Piggy Backs (Rocephin,
  Benadryl 25 mg). Their times follow in the same way, with the pushes and with the piggybacks. Rocephin is the one
  with a time of its own: its dose and time show in the cell once it is ticked.
- **Hydration change** (Note details): a tick, and then the bag (none, normal saline or lactated Ringer's, 250 to
  1000 mL). Asked only when the bag is not the IV's own. Sterile water is not a choice and is never recorded.
- **Primary infusion ended, Glut ended** (Note details): left blank, the primary infusion ends when glutathione
  starts or, with none, at the final pull, and glutathione ends at the final pull.
- **NAD** 25 to 500 mg, **Glut** up to 3.0 g; anything else through “Other…”.
- A **mast cell IV** (its visit type says Mast or MCAS) shows its own medicines without being asked.

**From the sheet**, the patient's name opens the same step screens for that patient; “All patients” or Escape
goes back. Tab goes from box to box; the buttons at the top go through the day's patients.

**No-show or cancelled.** From the foot of a patient's step screens (or the Note details of a row of the sheet), after
an “Are you sure?” asked in a box of the page's own, the
visit goes to a place of its own at the end of the day's list, where it can be put back. What was typed is kept, and no prescription is missed for it under “Visits without
Rx”. It is staff's word (`noShow` on the `log` record); the visit itself still comes from eCW.

On a wide screen the sheet behaves like a spreadsheet with frozen panes: it scrolls inside its own frame, and the
headings, the patient's name and the end of the row (the eCW note) stay in sight. Every box has its border, so an
empty one is seen as a box, and a filled one stands out. “Other…” in a list puts a box to type in the same cell
(Enter or leaving it keeps what was typed and adds it to the list; Escape or “Back to list” puts the list back):
no window opens on top of the page. An open “Note details” says whose it is and closes from its own corner.

**Who is where.** Several people fill in the same day's log at once, so each open page shows where the others are,
as a shared spreadsheet does: the box someone else is in has a frame in that person's colour with their name on
its corner (on the row's name when the box is in a part folded away on this screen), and the people who have the
day open are named at the top. Every 2.5 seconds, and at once when it moves to another box, a page says where it
is (`POST /log/here`: the day, the row's id, the box's name) and hears where the others are and whether anything
on that day was saved since; if so it shows it right away instead of at the next 20-second round. A colour is given
for the day, the first one nobody else on that day has (`src/shared/presence.mjs`); someone not heard from for 12
seconds has left. Only who, which day, which row and which box is kept (`here` records, one per person), never
what was typed.

Nothing the robot does removes what is typed here: its readings replace visits and prescriptions, never `log`
records. A row whose visit has left eCW's schedule stays on its day, under “No longer on the schedule”.

## Visits without a valid Rx

`/gaps` lists the IV visits of the last 14, 30 or 60 days that no prescription covered on their day, so staff do
not have to look for them date by date in eCW before asking the provider for a renewal that covers them
(`uncoveredVisits`). A visit is covered when a prescription for its IV, not one that is only asked for, runs over
its date, or is given as needed. A visit paid in cash (its eCW visit type starts with `CASH`) needs no IV
prescription: it is never on this list, and the day's sheet and the log say “Cash visit: no Rx needed” instead of a
red light (`isCashVisit`). Only the dates decide: a prescription whose doses have all been given since still
covered the visits given under it. One row per patient and IV: the dates (each opens its day), the first date a
renewal must cover, the prescription that ran out (or “None found in eCW”), and the renewal request: the same
“Request renewal” record as on the Prescriptions list, or “Requested in eCW …, not signed yet” when the request is
already in a telephone or web encounter. A visit leaves the list once a prescription that covers its date is read.
It knows the visits the site has, which are those up to today: eCW's future days are not read.

## What staff add to a prescription

On the Prescriptions list, without opening anything: **staff notes** are typed in the row and save by themselves,
and **Request renewal** records, with one click, who asked the doctor for a renewal and when (the “Renewal
request” column; it sorts and filters, so nobody asks twice). **Archive**, in the row (the page asks “are you
sure”) or on the Edit page, takes a prescription the doctor is not renewing off the list: it shows only under
*Status: Archived*, where it can be put back. Archiving changes nothing else: a visit of that IV is still checked
against it. **IVs last 60 days** counts the visits of the last 60 days that the site checks against each
prescription, so the ended ones a patient still comes for can be sorted to the top.

These (`remarks`, `renewalRequest`, `archived`, `prn`) are the staff's: the robot's reading of eCW never replaces
them. A row that stands for several stored records carries them on each (`membersOf`). Each saved eCW note shows
as a PDF file with the “open” sign: one click opens it in a new tab, where the browser's viewer also saves it.

A page left open learns that the site was published again (`/version`, asked every five minutes and when the
tab is shown again) and says so with a Reload button.

## Speed

Changing day should feel immediate, so:

- **The page is not loaded again.** On the Daily schedule and the Treatment log, ‹ › Today and the date box
  replace only the day's contents (`assets.mjs`, “changing day”). The date in the heading changes at the click; the
  day on screen dims and cannot be typed in until the new one is there. The days on either side are fetched ahead
  (kept in the browser's memory only, used for 30 seconds at most, dropped as soon as a box is saved), so the next
  click usually asks for nothing. A box still being saved is saved first; if it cannot be, the day stays. Without
  scripts the buttons are plain links.
- **Prescriptions and visits are read once.** Every page needs both lists whole, and they change a few times a
  day. Each has a *stamp* (`type: 'stamp'`) that every write through `store.mjs` replaces; a request reads the
  stamp and reuses the list it holds while the stamp is the same (`keepLists`). The robot writes through the same
  store, so its changes show at once. **Anything that writes to the table another way** (the AWS console, a
  one-off script) is seen by the site within a minute, the backstop age of a kept list.
- **Pages go compressed** (`web/index.mjs`): the Treatment log of a full day is 440 KB of HTML, 15 KB on the wire.
- **The website function has a whole processor** (`MemorySize: 1769`); building a page is processor work.

## Status

| Part | State |
| --- | --- |
| Website, daily print sheet, manual entry | Working; tested locally |
| AWS deployment (database, shared Helixona sign-in, 6 AM schedule) | Deployed to us-west-2 |
| eCW sync: headless browser, flow, merge | Built and tested (browser bundle starts; not yet run in AWS) |
| eCW sync: the eCW screen steps | Written from a description of the screens; **never run against eCW** – see below |

### How the eCW sync works

Each morning the job signs in to eCW (web, V12) with a headless browser and:

1. Opens Practice → Office Visits → Resources and, for each of the resources `IV-1`, `IV-2` and
   `IV - 3`, reads today's visits (time, patient, visit type, status). These become the three
   columns of the daily sheet. Cancelled, no-show and rescheduled visits are left out.
2. For every patient on that list, opens Hub → Encounters and, for each kind of IV, views the notes
   of the most recent visits where that IV was given (status `IV Locked`, `IV Comp` or
   `IV in sess`, or a past visit left in an arrival status), up to eight for the IV they are
   scheduled for today and two for their other IVs.
   - The newest note that has prescription dates gives the prescription. Both note formats are
     read: older (`Rx Start Date`, `Rx End Date`, `Total`, "This is IV treatment # n/total") and
     newer (`IVRx Start Date`, `IVRx End Date`, `Treatment #: n/total`). A third wording gives `IV Rx Start Date`
     and only the length (`Frequency/Duration: 1-3 x per week, 20 weeks`): the end date is the start plus the weeks.
   - The treatment number is typed by hand in eCW and is often `tbd`, `NEED RX` or missing. The job
     takes it from the newest note of that prescription that has one and keeps that note's date;
     visits given after that date are added to it. If no note has a number, the visits given under
     that prescription are counted (among the 200 most recent encounters).
   - The IV's name is the visit type. Lab draws, port access or de-access and PRP Prep visits appear on the sheet but have
     no prescription lookup.

3. (Telephone and web encounters whose reason mentions an IV order are read the same way, from their "Virtual Visit" tab.)
   In the same encounter list, opens the last three provider visits (F/U, NP, telemed...) and reads the
   `IV Prescription:` blocks. These start or renew a prescription; the end date is the start date plus
   `Duration: N weeks`. If the block leaves the IV's name blank, it is named only when the block
   has the full contents of a known IV (and shown as such); otherwise it is listed as “IV not named in note”.
   Prescriptions written with the newer eCW form “Helixona Treatments Prescriptions” are read too: it never
   writes the IV's name, so the IV is told from the fixed text each of its choices writes (`docs/ecw-iv-note.md`).
   Where `Duration` is left blank the length is the practice's usual 20 weeks, which is what staff count with, and
   the row says that its end date is assumed. The count of IVs can only make it shorter (24 IVs at 2 a week run
   out in 12 weeks); it never makes it longer (60 IVs at “1-2 per week” are 20 weeks, not 30).
   A Foundational Flow titrate that the order's own comments limit to one dose (“Precautions/Comments: Flow 5
   only. No titration.”) is that dose, not the titrate: the form has no choice for a single low dose
   (`singleFlowDose`).
   An order still without a name is compared with the clinic's recipe book (below).

   **What was read of a note is kept** with the patient (`read` records), so a note that is weeks old is not opened
   again. That reading is stamped with `PARSER_VERSION` (`ecw-parse.mjs`): when what is read out of such notes
   changes, the number goes up and everything kept under an older one is read again, except notes that hold none
   of the words that are ever read. (A reading kept from before the robot understood an order with a blank
   `Duration` once hid a renewal for good.) After such a change, read everyone again (`scripts/backfill.sh`).

#### What the provider's note still lists

A follow-up note ends with what the patient is on (“Therapies prescribed: … Continue IVRx: Mito Boost …”). It is
not an order, since it has no dates, but it says the provider means the IV to go on (`listedIvs`; a line that stops
or holds an IV lists nothing, and “EBOO” alone is the procedure, not the IV). Each prescription carries the date
of the latest note that lists its IV (`listedOn`). One that ended more than 60 days ago with no IV since would be
“Not active” and leave the list; while such a note is no more than 90 days old it stays **Expired**, says “still
listed in the provider's note of …”, and can be asked for: a renewal is what is missing.

#### Encounters eCW does not open

A telephone or web encounter assigned to someone who has left does not open: eCW answers “… is inactive. Please
assign to another user”, to the robot as to anyone. Many renewals are written in such encounters. The robot only
ever presses that notice's “OK”; it cannot reassign anything. So:

- each such encounter is remembered with the patient (`blocked` on the `read` record: date, type, the IVs its
  “Reason” names) and tried again, at most once a week, at later readings: once someone reassigns it in eCW it
  opens, and its order is read;
- the prescriptions it may be about (those of the IVs its reason names, or all of the patient's when it names none,
  whose dates it falls in, or the month before they start) say so in red on the list: “eCW does not open the TEL
  of 9/3/2026: reassign it in eCW”. Typing `reassign` in the list's filter shows them all.

#### Which note files a row shows

Every note a prescription was read from is kept as a PDF, but a row lists only those that say what it says:

- With the provider's order there (a follow-up note, a telephone or web encounter), only that is listed. An IV note
  is not where a prescription is written, and its start date is sometimes left as it was after a renewal: beside
  the order it only confuses.
- When IV notes are all the robot found, they are listed, as IV notes, and the row says “from IV notes only”: its
  dates are the IV notes', to be checked in eCW when in doubt.
- A prescription given as needed (PRN) is renewed in the IV visit itself, so its IV notes are its source: the one
  of its first day comes first, marked “Rx”.

#### Requests in telephone and web encounters

Staff ask the provider for a prescription, or its renewal, in a telephone or web encounter: they write the request
in its message and the order itself under “Virtual Visit”, for the provider to sign. The order is there from the
moment it is asked for, so it is **not a prescription until the provider answers in that encounter**. The
encounter's status says nothing about that (answered ones stay “Open”, and unanswered ones get “Addressed”).

- The robot reads the encounter's message and its “Action Taken” before it opens “Virtual Visit”. The provider's
  answer is words such as “encounter reviewed. Agree with plan and IV.”, “Agreed”, “approved”, “please see new …
  Rx”, or “done per request” under Action Taken (`providerAnswered`). The request's own words (“if agreeable to
  plan”, “if you agree”) and a question back are not an answer.
- With no answer the order is saved as **Requested**: no IV counts as valid under it, the visit is red on the
  day's sheet (“Rx requested in eCW on …, not signed by the provider yet”), and the prescription it would renew
  stays Expired, not Renewed. The row says when it was asked.
- An unanswered encounter is opened again each time its patient is read, for 60 days, so the answer is picked up
  when it comes. After that no answer is coming, and opening it daily would only fill the encounter's own log in
  eCW with the robot's visits. An answered one is kept and not opened again.
- Providers often do not answer in writing: they sign, and the nurses go by the prescription. So an unanswered
  order is a prescription all the same **when the notes carry it**: another note has this very prescription (the
  same IV and start date, in the IV notes or the provider's own), or the IV note of the latest IV given within
  its dates gives its start date (to within three days). The robot opens that one IV note to see, once
  (`checkedTo` on the kept order), and keeps the order as signed (`signedBy: 'notes'`).
- When the provider signed some other way, staff say so under Edit (“Mark as signed”): their word stands until
  the robot finds the answer itself.
- A request that is plainly a prescription already signed (the same kind of IV, starting or ending within ten days
  of it: the provider wrote the order in a note, with dates a little apart) is not shown as a row of its own; its
  file is listed with that prescription's.
- A request counts while the time it asks for lasts. One that was never answered and whose dates have passed is
  “Never signed”: history, shown only with “Show past ones”, and it says nothing about a visit's prescription.

#### Global Alerts

Staff also keep the current prescription in the patient's Global Alerts in eCW, as an alert named “IV Rx”: its notes
give the IV and the day it starts, and the end is in the notes too or in the alert's own “Expiry Date”
(`Mito Boost 9/18/26` with expiry `02/05/2027`, `Foundational Flow 25 (Titrate) 12.07 - 04.26.27`...). The robot
reads them for every patient it reads, before opening the Hub:

- “Global Alert” on the visits screen, with the patient's row selected, opens the window; the patient's alerts are
  its table at the right. That window is also where alerts are added and removed, so **only “Cancel” is pressed in
  it**: never “OK” (it saves), never the practice's list at the left (a click there adds that alert to the
  patient), never the pencils, the bins or “New”. The row stays selected, so the Hub opens without another click
  (a second click would take the selection away).
- The window's heading must carry the patient's name, or nothing in it is used.
- An alert that is the same prescription as one read from the notes (same IV, start or end within 10 days) adds
  nothing, except an end date where the note's own was only assumed.
- One that no note shows becomes a prescription of its own. The row says “from the eCW Global Alert”, with the
  alert's text, and has no note files. Where the alert writes no year, the latest such period that has begun is
  taken and the row says so; where it writes no end, the usual 20 weeks; where it writes only its end
  (`Mito Boost` with an expiry date), the start is put 20 weeks before it and the row says so.
- An alert with only the IV (`Migraine PRN`, `Mito Boost`) has no dates. It is the latest prescription of that IV
  in the notes, if there is one (and marks it “as needed” when it says PRN). With no such note, an “as needed” one
  is still a prescription, counted from the day the alert was first seen; any other is counted
  (`alert:no-dates`) and left, since nothing says when it starts or ends.
- When the alert is corrected, or the note with that prescription is found later, the prescription saved from the
  alert gives way to it, and what staff had set on it goes over (`alerts` in the patient's `read` record remembers
  what was saved).
- “IV Rx Notes” alerts are remarks and are not read. An “IV Rx” alert with no date is counted
  (`alert:not-made-out`), not guessed. If the window cannot be read, the chart is read as before
  (`alerts-not-read`).

#### The recipe book

The clinic's recipe book says what goes into each IV. It is the clinic's own and is **not in this repository**:
the robot reads it when it runs, from `reference/iv-recipes.json` in the private notes bucket (the site has no
access to that folder). Here is only how to compare (`src/sync/recipes.mjs`):

- The file lists substances, each with its spellings, and recipes: an IV's name on the schedule, what it contains
  and what it may contain. One IV can have several recipes (one per dose).
- An order's IV is the one whose recipe has everything the order names. Among several, the one the order covers
  best; a recipe is not used when the order names less than 70% of it, and two IVs about as close give no name.
  Foundational Flow at its different doses has one list of contents, so those are never told apart this way.
- It comes after the name written in the note and after the texts the notes always use. The row says
  “named from its contents”.
- An order saved earlier as “IV not named in note” is looked at again each time its patient is read. When it gets
  a name, the unnamed prescription is replaced by the named one, and what staff had set on it goes over.
- Without the file the run goes on, and those orders stay unnamed (`recipe-book-not-read` in the run's counts).
- For development, `RECIPES_FILE` points to a file of the same shape. The tests use a made-up book.
   A prescription written to be given as needed (“prn” where the IV is named or its frequency is said, never in a
   standing order about another medicine) is marked so, and the site shows it as PRN.
   The note of the IV visit on the day a prescription starts, where it was written or renewed, is kept as the first
   of its sources (“Rx note”): staff check a prescription against that note.
   The diagnoses written with a prescription are kept: they are what the IV note's assessment needs.
   The first time a patient is read, and when past days are loaded (`scripts/backfill.sh`), the robot goes back
   **two years**: every IV had in that time, up to 60 provider visits and 20 telephone or web orders. Later
   mornings read only what is new. A patient whose full read was made when it reached one year is read in full
   once more (the `days` kept with what was read of each patient).
   A day far back is reached through the calendar that eCW's date box opens (the box cannot be typed in): the
   day after the wanted one is chosen there, and eCW's own “previous day” makes the last step. If the box then
   shows the day wanted, eCW really was on the day chosen. Otherwise the robot starts over and goes back one day
   at a time.
   Visits of a day more than 45 back are not kept on the site (`KEEP_VISITS_DAYS`): such a day is read only to
   find patients who no longer come, and their prescriptions. That a patient was read, and when, is kept with
   what was read of them, so nobody is read twice.

IVs the patient is not scheduled for today and has not had in 180 days are skipped (their
prescriptions have expired).

**Titrates.** The schedule names each visit by its dose (`Flow 5` … `Flow 25`, `MegaC 25g` …), but the doctor
writes one prescription for the titrate, and eCW's IV notes are filed under each dose. The site shows the doses of
one titrate (same patient, same start date) as the one row they are, `Flow 5-25` or `MegaC`, with the whole count:
the treatment number in the notes runs on from one dose to the next. Only the doses of one titrate are put
together: `Flow 50` is its own prescription, and so is Mega C beside a Flow titrate, whatever dates they share. The
Mega C titrate starts at 25 g, where the Foundational Flow one ends, so a `Flow 25` visit can be given under either.

**What is current and what is past.** A prescription at or past its end date that a later one has taken over
(the same IV, or the next step in vitamin C: a finished Flow titrate is followed, not renewed) is “Renewed”. One
that ended more than 60 days ago with no IV given under it in the last 60 days is “Not active”. One written to be
given as needed is “PRN” (read in the order, or said by staff on the Edit page) and never expires. Renewed, not
active and archived ones are history: the list leaves them out unless “Show past ones” is ticked. “Expired” is left for those nobody has renewed. The stored records are not changed by any of this (`mergeSameOrders`).

So prescriptions are picked up patient by patient as they appear on the schedule; eCW has no screen
listing every patient's IV prescriptions at once. A prescription whose first IV has not been given
yet is not visible to the job until that first visit's note exists.

The day is read in three runs, one per IV column, all started at 6:00 AM. For each prescription the job
keeps a PDF copy of the eCW note(s) it was read from in a private, encrypted S3 bucket; signed-in staff
open it from the site (“eCW note”), and each view is logged.

The job is read-only. It never opens "View Orders" (eCW saves on its own when that window is used),
never clicks patient-name links, the Room field or calendar appointments, and never logs web
addresses or anything it reads.

### Writing the IV note into eCW

The one thing that writes into eCW is “Send to eCW” on a Treatment Log row (Note details). It fills the
visit's IV infusion form, assessments and vitals from what the nurse recorded, reads the note back, and
leaves it unlocked for the nurse to review and lock. It is built for Mito Boost and Cellular Boost; for any
other IV the button answers that its note is written in eCW by hand. It was offered only for eCW's test charts
(“Test, …”) until the clinic asked for every patient, on 2026-12-31 (`meta/ecwNote.realPatients` in the table;
without that record, or with it set to false, only test charts again). If anything the note needs is missing or
does not fit the eCW form, nothing is written and the row says why. See `docs/ecw-iv-note.md`.

To load patients who are not on today's schedule, run the job for earlier days: payload
`{"column":1,"daysBack":5}` uses the IV-1 schedule of five days ago and skips anyone read in the last week.
`scripts/backfill.sh <first> <last>` does this for a range of days, one day at a time. It starts the runs without
waiting on them and reads their answers from the robot's log: a run can take 15 minutes, and a connection held
open that long is not sure to last (a run cut that way was counted as failed while it went on reading).

### What the eCW connection still needs

- **The login page has not been seen.** `login()` in `src/sync/ecw-screens.mjs` is a best guess
  (user name, then password). It must be checked on a first supervised run.
- **Nothing has run against eCW itself.** The steps were written from a written description of the
  screens and pass against a stand-in page (`test/fixtures/ecw-mock.html`) built from that same
  description. Expect adjustments on the first real run; `scripts/ecw-capture.mjs` can capture a
  masked outline of any screen that behaves differently.
- **A dedicated eCW login** that does not ask for a texted or app code at sign-in, saved in the eCW
  secret together with the eCW address.
- The screen steps were checked point by point against eCW on 2026-12-22 by a person-driven
  browser assistant, and corrected; the job itself has still not run against eCW.

## Run locally

```bash
npm run dev -- --seed
```

Opens on http://localhost:3000 with made-up sample records and no sign-in. Data is kept in
`.data/db.json`. Run the tests with `npm test`. The site itself needs nothing installed (Node 22+); `npm install` adds the QR-code library used on the authenticator setup screen.

## Deploy to AWS

Requires the AWS CLI, Node 22+ and credentials for the Helixona AWS account.

```bash
./scripts/deploy.sh
```

This creates a DynamoDB table (encrypted, point-in-time recovery), two Lambda functions (website and
sync), two Secrets Manager secrets, and an EventBridge schedule (`cron(0 6 * * ? *)`, time zone
`America/Los_Angeles`). The script prints the website URL.

### The site's own address

The address AWS gives the site is long and cannot be changed. To give it one of your own
(`iv.example.com`):

```bash
SITE_DOMAIN=iv.example.com ./scripts/deploy.sh
```

The script asks AWS for the address's certificate, puts CloudFront in front of the site (it passes
every request on as it is and keeps no copy of any page), and prints the two DNS records to add where
the domain is managed: one proves the address is yours, one points it at the site. Once the first is
in place AWS issues the certificate (minutes); run the script again and the site answers at its own
address. The address AWS gave it keeps working. Later deploys keep the address without being told.

### Sign-in

The site has no accounts of its own. It uses the shared Helixona login (the `helixona-prod-users`
user pool): the same email, password and authenticator app as Helixona Assistant and the other
Helixona systems. The sign-in screen is the site's own page, built to match Helixona Assistant's
(same design, wording and steps: password, new password for a temporary one, authenticator setup,
authenticator code, forgot password). It talks to the shared login server to server
(`src/web/cognito.mjs`); the deploy script registers the site there as the app client
`helixona-ivs` and creates the access group `iv-schedule`.

A person can open the site if they are in the `admin`, `staff` or `iv-schedule` group. To give
access to someone outside those groups:

```bash
aws cognito-idp admin-add-user-to-group --region us-east-1 --user-pool-id <shared pool id> --username <their login email> --group-name iv-schedule
```

The authenticator code is asked once per browser and then remembered for 365 days (`REMEMBER_DAYS` in
`template.yaml`), the same as the Helixona dashboard; the password is always asked. Resetting the
password from this site forgets that person's browsers.

To look at the sign-in screens locally with a pretend login (any email, password `demo`, code
`123456`; an email starting with `new` shows authenticator setup):

```bash
npm install
```

```bash
npm run dev -- --login --seed
```

### eCW login

Save the eCW address and login in the secret shown as `EcwSecretArn` (JSON keys `url`, `username`,
`password`). Never put them in this repository. To run the sync on demand:

```bash
aws lambda invoke --function-name <SyncFunctionName> /dev/stdout
```

## Patient data

This site holds protected health information. Before real patient data goes in, the AWS account
needs a signed Business Associate Addendum with AWS (AWS Artifact). The app requires sign-in for
every page, keeps an audit log of who changed which record (record ids only), and never writes
patient details to logs. Do not commit real patient names to this repository; the sample data is
fictional.

## Layout

```
src/shared/   business rules (status, matching, validation) and storage
src/web/      website: routing, pages, sign-in
src/sync/     6 AM job: headless browser, eCW screen steps, merge into the database
scripts/      local dev server, build, deploy, eCW screen capture
template.yaml AWS resources
```
