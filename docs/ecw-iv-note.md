# Writing the IV infusion note in eCW (tried by hand-run test, not built into the site yet)

What the clinic's training videos do, what the screens look like to the robot, and what is missing.
Try only on a "Test," patient until the clinic approves real ones.

## Status (2026-12-28)

Works. With the permissions the clinic added, a temporary job filled the whole note of the videos on a
test patient's open visit (Procedures, Assessment, Vitals, CPT codes). Read back in a new session, every
line of vitals, diagnoses, procedure and CPT codes matched the videos' own note. Not locked.
`MVC/MVC` and `AVC/ANC` open too, but have not been filled in.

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
| Ascorbic or not, which pushes, materials | Recipe book: **needed** (the form words the recipe, but the pushes and materials are ticked one by one) |
| Time of each push, primary stop when glutathione follows | Treatment Log, "Note details" |
| HR, RR, temperature, oxygen | Treatment Log, "Note details" (blood pressure is in the row) |
| Port flush, Rocephin, Zofran, Toradol, Benadryl, mast cell medicines | Treatment Log, "Note details": a time means it was given |
| Verified by | Treatment Log, "Note details" |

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
  NAD: 25, 50, 100, 150, 200, 250, 500 mg.
