# Writing the IV infusion note in eCW (not built yet)

What the clinic's training videos do, what the screens look like to the robot, and what is missing.
Try only on a "Test," patient until the clinic approves real ones.

## Status (2026-12-24)

Blocked: the robot's eCW user gets "Permission denied" on **Vitals**, **Assessment** and
**Procedures**, and has no **Lock** button. It can open the note. An eCW administrator has to grant this.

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
| Ascorbic or not, which pushes, materials | Recipe book: **needed** |
| Time of each push, primary stop when glutathione follows | **Not in the log** |
| HR, RR, temperature, oxygen | **Not in the log** (blood pressure only) |
| Port flush, Rocephin, Zofran, Toradol, Benadryl | **Not in the log** |
| Verified by | **Not in the log** |

Never fill in a value nobody recorded: the note says what was actually given, and when.
The async Lambda retry must be off for writing, or a failed run would write twice.
