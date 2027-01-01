# Writing the IV infusion note in eCW

What the clinic's training videos do, what the screens look like to the robot, and what is missing.
`src/shared/ecw-note.mjs` turns a Treatment Log row into a plan; `src/sync/ecw-note.mjs` types it in.

## Status (2026-12-28)

Built for **Mito Boost**, and only for eCW's test charts ("Test, ...") until the clinic says otherwise
(`meta/ecwNote.realPatients` in the table). From Treatment Log values the robot wrote a whole note on a
test patient's open visit: form, six assessments, vitals, twenty CPT codes, in about three minutes, and
read it back. It never locks. `MVC/MVC` and `AVC/ANC` are filled by the same labels but have only been opened, not saved.

Before real patients: the diagnoses of the prescriptions already on file must be read from their stored
PDFs (new reads keep them), and the prescription form below must be read by the morning sync.

**2026-12-31:** the clinic asked for “Send to eCW” on every patient, and `realPatients` was set to true. What
stood between a real chart and the robot then: the nurse confirms each send in the page; the visit must be the
only one like it on the eCW schedule; the chart and the visit that open must carry the same name, date and time
(else nothing is typed); a prescription without diagnoses on file, or an IV other than Mito Boost or Cellular
Boost, is refused with the reason; the note is read back and never locked. Not yet seen on a real chart when it
was turned on: the first sends are to be read in eCW with care. To go back to test charts only, set
`realPatients` to false in that record.

**2026-12-31, later:** the three forms were read with the robot's "look" (below), and the other IVs were mapped:
Cellular Boost, Chelation, Detox Prime, Foundational Flow 5 to 50 g, Mega C 25 to 100 g, Migraine, Mini Mito Boost
(ascorbic acid) and Cognitive Support, Core Restore, Eboo Boost, Essential Aminos (the form's other treatment).
Their entries are built from the clinic's recipe book, which is not public, so they are kept privately: the `meta`
record `ecwForms`, read with `useFormBook`. Not mapped: Mast Cell (its medicines have a section of their own), Mega C
15 g and Hydration (not among the form's choices), Mini Mito Boost - Custom (no fixed recipe), cash visits. None of
the newly mapped IVs had been sent when this was written: the first note of each is to be read in eCW with care.

## The three forms are not worded alike

Read on 2026-12-31. The same choices of IVs, sites and materials in all three; the differences the robot allows for:

| | OVC/ONVC | MVC/MVC (Medicare) | AVC/ANC (Anthem) |
|---|---|---|---|
| Rocephin's dose | 1 Gram, 2 Grams | 1 gram, 2 grams | 1 Gram, 2 Grams |
| The B complex push | B Complex 100 (radio) | B Complex 100 (tick box) | B-Complex 100 (radio) |
| Glutathione, how much | a list: 200mg ... 1,000mg | a list: 1mL (200mg) ... 5mL (1000mg) | boxes: 1mL (200mg) ... 5mL (1000mg) |
| NAD | 25 to 500 mg | 25 to 250 mg | 25 to 250 mg |
| First box of the other treatment's total time | Less than 90 mins | Less than 90 minutes | Less than 90 minutes |

Each form has two lists of IVs, one per treatment ("Primary Infusion - Ascorbic Acid" and "- Non-Ascorbic Acid"), each
with its own start, stop and total time. A line that asks how much NAD comes with some IVs only (it appears once the
IV is chosen): when it comes and no NAD was recorded, the robot stops before saving. The bags the forms have a box
for: sterile water 250, 500 and 1000 mL, lactated Ringer's 250 mL, saline 250 and 500 mL. A larger bag of the last
two cannot be ticked by anyone: the note is sent without a bag among its materials, and the row says so.

## How it is asked for

"Send to eCW" on a row's Note details -> the site checks the row (`buildNote`) and says what is missing ->
records `ecwNote: sending` with a token on the row -> starts the sync function with `{ write: { id, token } }`
-> `runWrite` acts on that token once, and puts the outcome on the row: `sent`, `failed` (nothing in eCW)
or `check` (part may be in eCW: a person must look; it is not sent again).

## Looking at a form

To learn what a form offers (how each IV, material and push is worded in it), the sync function takes
`{ "look": { "id": "<a visit of a test chart>", "form": "IV Infusion - OVC/ONVC" } }`. It opens that visit of one of
eCW's test charts, opens the form, presses each drop-down's button so that its list fills, and writes to the log the
boxes in the order they stand and every list's choices (`lookAtForm`). Nothing is ticked, chosen or typed, and the
form is not closed, so eCW keeps nothing. People's names are counted, not copied.

## Reaching the visit's day

A visit of five days ago or more is reached through the calendar of the date box (`jumpToDay`, as the reading robot
does), not by pressing "previous day" once per day: eCW is asked for a list at each press, they come back late, and
the list on screen was then not that day's, so a visit of weeks ago was said not to be on the schedule (2026-12-31).
The list is looked at up to three times before that is said. The log has `visit:list:a:b:c:d` for each look: how many
visits the list has, how many of this patient, how many at this time, how many of this IV.

## What eCW says while saving

While saving, eCW may show something besides the three things the robot knows (below).

- A notice with nothing to choose (one button, "OK" or "Close") only tells something. The robot closes it, as a person
  would, and tries to close the form again. If eCW keeps showing it, eCW will not save the form: the robot stops,
  nothing is kept, and the row says why in eCW's own words ("eCW would not save the IV form. It said: ...").
- A question (two buttons or more) is never answered: the robot stops, the row says "check", with what the question
  looked like and what it asked.

What eCW said goes to the visit's own row only, never to the log: the log has the heading and the buttons.
First met on 2027-01-01, on a real visit of four weeks before: a notice headed "eClinicalWorks" with "OK" each time
the form was closed, and nothing saved. What it says is still to be read from the row of the next attempt.

## Looking at a note again

A row whose sending stopped part-way says "check": part of the note may be in eCW. `{ "check": { "id": "<the visit>" } }`
to the sync function has the robot open that note and read it, pressing nothing in it (`readVisitNote`). With no IV
form in the note, nothing was saved: the row goes back to "not sent" and can be sent again. With the form there, the
row says what the note does not have yet (by kind: the vitals, the assessments...), to be finished in eCW by hand.

## Steps

1. Office Visits -> the row -> `.spanName` in the patient cell opens the progress note
   (`#pnController .patient-identifier-span` names the patient; check it before anything else).
   The header also shows "Primary Insurance".
2. Sections open with `a` "Vitals:", "Assessment:", "Procedures:" (`loadProgressNotePopup`).
3. Procedures -> Dynamic -> search "IV Infusion" -> template by insurance:
   `OVC/ONVC` out of network (Blue Shield too), `MVC/MVC` Medicare, `AVC/ANC` Anthem / Blue Cross.
4. Assessment: every ICD code under "Primary Diagnoses" of the IV prescription.
5. Closing the form saves it. ICD-CPT window: OK, then Yes.
6. Review, then Lock (a person's job unless the clinic decides otherwise: it cannot be undone).

Total infusion time: exactly 90 minutes counts as "Less than 90 minutes".

## Where each value comes from

| In the note | Source |
|---|---|
| Template | Insurance in the note's header |
| Ordering provider, ICD codes | The IV prescription in eCW |
| Primary infusion, site, start, NAD, glutathione amount and start | Treatment Log |
| Administered by | Treatment Log (the name must exist in the eCW form) |
| Ascorbic or not, the form's choice, what is always in the bag | `RECIPES` (Mito Boost from the videos; Cell Boost from the clinic's own prescriptions) and, for the other IVs, the private record `ecwForms`, built from the recipe book and the forms as read |
| The bag itself | The recipe when it names it; a "Hydration change" in the Treatment Log (another bag, or none) overrides it. Sterile water is never chosen in the log |
| Which pushes and piggybacks, and each one's material | Treatment Log, "Pushes: Which" and "Piggybacks: Which" (left untouched: what the row's notes list, else the IV's own, `usualGiven`). The eCW form words them all as pushes |
| Time of each push, piggyback and add-on | Worked out, never typed: one a minute, the first a minute after the IV starts; the recipe's pushes, the add-on pushes, the recipe's piggybacks, the add-on piggy backs (the clinic's rule, 2026-12-30; one minute apart is still to be confirmed) |
| Primary stop, glutathione stop | Treatment Log if typed; else the glutathione start (or the final pull when there is none), and the final pull |
| BP, HR, RR | Treatment Log, in the row. Required |
| Temperature, oxygen | Treatment Log, in the row. Written when they were taken; left blank in eCW when they were not |
| Zofran, Toradol, Benadryl | Treatment Log, "Add-Ons": ticked means given |
| Rocephin | Treatment Log, "Add-Ons": ticked, with its dose and its own time |
| Port flush, oxygen, mast cell medicines | Treatment Log, "Note details" |
| Verified by | Whoever gave the IV ("Initials") |

Never fill in a value nobody recorded: the note says what was actually given, and when.
The async Lambda retry must be off for writing, or a failed run would write twice.

## What the screens need (found in the test)

- Opening the note sometimes takes over 45 s. A locked note opens as plain text, without `.patient-identifier-span`.
- The window is `.modal.in#pn`; its x (`#pnModalBtn1`) saves. **Escape closes it too.** Ending the browser without closing the window saves nothing.
- Form fields have fixed ids in OVC/ONVC: `common_SingleSelect…` (radio), `common_MultiSelect…` (tick box),
  `TimePicker…_common` (time as `08:00 AM`; its date is the `input[type=date]` just before it, ISO).
  The ids of the other two forms have not been read.
- Drop-downs are `.display-drop-down` with `button.btnDD`; the list may need a second click. Choosing the
  primary infusion makes the NAD amount appear. The form words the recipe and the push volumes itself.
- Tick or choose, then read the field back; save only if every one is right.
- On closing: "Dynamic Forms - Formatting Issues" -> Acknowledge (not in the videos), then x again if the form is still there;
  "ICD - CPT Association" -> OK; "Do you want to continue ?" -> Yes. Stop at any other question.
- Assessment: search the code in `input.v2-assessment-search-box`. **One code has several names**: choose the row
  with the exact code and name of the prescription. Every diagnosis also goes to the Problem List (PL is ticked by
  itself), and removing it from the note leaves it there.
- Vitals: the visit's row is `tr[id^=vital]` whose date ends in `*`; click the cell, then
  `input[data-fieldlabel^="*BP"]` (`*HR`, `*RR`, `*Temp`, `*Oxygen`).
- Cash visits have their own forms ("Cash - ..."): not in the videos.
- The form offers these sites only: R/L AC, RFA, LFA, R/L Wrist, R/L Hand. The log also has upper arm, Port and PICC.
  NAD: 25, 50, 100, 150, 200, 250, 500 mg. Glutathione: 200 to 1,000 mg. Ordering provider: the physician, or "NP/PA".
- A drop-down is `.display-drop-down`; `button.btnDD` fills `ul.list-multiSelect-search` with **one `li`** holding a table of
  `tr[title]` rows (the title is the choice). The choice then shows as `.badges-text`. Long lists scroll in a box of eCW's own.
- `#pnController .patient-identifier-span` is there twice; the first is hidden until the note is scrolled.
- The form's own wording is the anchor for what has no label: "Ordering Provider:", "After informed consent was obtained",
  the `.section-header`s, "Concurrent Infusion:", "Oxygen Start:" / "Oxygen Stop:". Time boxes are `input[id^=TimePicker]`.
- In the saved note a push reads "Push Time: mm/dd/yyyy hh:mm AM"; a standing-order medicine "Zofran: 4mg mm/dd/yyyy hh:mm AM".
- "Administered by" and "Note verified by" must be the same person (the clinic's rule).
- Leaving without closing the form saves nothing: that is how a failed attempt is abandoned.

## The prescription

Newer prescriptions are written with the dynamic form "Helixona Treatments Prescriptions" (in real use since
December 2026, so far in telephone encounters). In the note it reads:

    IV Prescription                      (no colon; the older blocks start "IV Prescription:")
    Ascorbic Acid - IV Infusion - <the IV's fixed text>
    Concurrent Infusion: ...             (NAD, on Mito Boost)
    Sequential Infusion: ...
    Primary Diagnoses: code name, code name
    Standing Orders: ...
    Frequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)
    Start Date: mm/dd/yyyy
    Non-Ascorbic Acid - IV Infusion: <fixed text>      (a second order, with its own frequency and start date)

The form never writes the IV's name: each of its fifteen choices writes a fixed text. `FORM_TEXTS` in
`src/sync/ecw-parse.mjs` holds those texts as read from the form (open it on a test chart, choose, press
Preview: `#SectionPreviewContent` shows what would be written, and nothing is saved). Cellular Boost and Mito Boost
differ by a few words only. If the clinic rewords a choice a little it still reads; reworded a lot, the order shows
as "IV not named in note" until the text is added here. An order with no start date or no frequency ticked is not kept.

The morning sync reads these wherever it already looks (follow-up visits, telephone and web encounters about an IV).
In eCW's own test charts every past visit that is not an IV is read, since there nothing is closed out and the
prescription sits in whatever visit was at hand. Every code under "Primary Diagnoses" goes into the note's
Assessment (`parseDiagnoses`).

When a note already has a saved dynamic form, eCW loads it by itself a few seconds after "Dynamic" is pressed and
replaces whatever was opened meanwhile: wait for it before choosing another form.
