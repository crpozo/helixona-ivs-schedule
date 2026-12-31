// Merge a fresh eCW pull into the store.
import { isIsoDate, parseRx, parseAppt, STAFF_FIELDS } from '../shared/logic.mjs';

/**
 * Upserts by ecwId. Fields that staff type on the website (remarks / notes) are kept.
 * Prescriptions are not removed here: each pull only covers the patients on that day's
 * schedule, so an absent prescription just means the patient was not seen today. The one exception is
 * `renamed`: an order saved without a name that the same order, named now, replaces ({ from, to }, eCW ids), or a
 * prescription saved from a Global Alert that the corrected alert, or the note it was written in, replaces.
 * What staff set on the unnamed one goes over to the named one, unless that one has its own.
 * Appointments that came from eCW earlier are removed only for the dates (and IV columns) the pull covered.
 * Manually entered records (no ecwId) are never touched.
 */
export async function applySync(store, { prescriptions = [], appointments = [], covered, renamed = [] }) {
  const result = { rxUpserted: 0, apptUpserted: 0, apptRemoved: 0, skipped: 0, rxRenamed: 0 };

  const existingRx = (await store.list('rx')).filter((r) => r.ecwId);
  const seenRx = new Set();
  for (const p of prescriptions) {
    const { rx, errors } = parseRx(p);
    if (!p.ecwId || errors.length) { result.skipped++; continue; }
    const id = `ecw-${p.ecwId}`;
    const prev = existingRx.find((r) => r.id === id);
    await store.put('rx', { ...rx, remarks: prev?.remarks ?? '', renewalRequest: prev?.renewalRequest, archived: prev?.archived, prn: prev?.prn, confirmed: prev?.confirmed, id, ecwId: String(p.ecwId), source: 'ecw', usedUnknown: Boolean(p.usedUnknown), usedAsOf: isIsoDate(p.usedAsOf) ? p.usedAsOf : '', visitCount: Number(p.visitCount) || 0, usedSince: Number(p.usedSince) || 0, nameFrom: p.nameFrom ?? '', asNeeded: Boolean(p.asNeeded), endFrom: p.endFrom ?? '', requested: Boolean(p.requested), requestedOn: isIsoDate(p.requestedOn) ? p.requestedOn : '', yearGuessed: Boolean(p.yearGuessed), startGuessed: Boolean(p.startGuessed), undated: Boolean(p.undated), alertText: String(p.alertText ?? '').slice(0, 300),
      // The provider's latest note that still lists this IV, and the encounters eCW would not open that may hold its order.
      listedOn: isIsoDate(p.listedOn) ? p.listedOn : '', unread: (Array.isArray(p.unread) ? p.unread : []).filter((u) => isIsoDate(u?.date)).slice(0, 10).map((u) => ({ date: u.date, type: String(u.type ?? '').slice(0, 20) })),
      diagnoses: p.diagnoses?.length ? p.diagnoses.slice(0, 20) : prev?.diagnoses ?? [], notes: p.notes?.length ? p.notes : prev?.notes ?? [] });
    seenRx.add(id);
    result.rxUpserted++;
  }
  const gone = new Set();
  for (const { from, to } of renamed) {
    const old = existingRx.find((r) => r.id === `ecw-${from}`);
    if (!old || gone.has(old.id) || !['none', 'alert'].includes(old.nameFrom) || from === to || !seenRx.has(`ecw-${to}`)) continue; // only once its replacement is saved
    gone.add(old.id);
    const now = await store.get('rx', `ecw-${to}`);
    const kept = Object.fromEntries(STAFF_FIELDS.filter((f) => old[f] && !now?.[f]).map((f) => [f, old[f]]));
    if (Object.keys(kept).length) await store.patch('rx', `ecw-${to}`, kept);
    await store.remove('rx', old.id);
    result.rxRenamed++;
  }
  const existingAppt = (await store.list('appt')).filter((a) => a.ecwId);
  const seenAppt = new Set();
  const coveredDates = new Set();
  for (const a of appointments) {
    const { appt, errors } = parseAppt(a);
    if (!a.ecwId || errors.length) { result.skipped++; continue; }
    const id = `ecw-${a.ecwId}`;
    const prev = existingAppt.find((x) => x.id === id);
    await store.put('appt', {
      ...appt, notes: prev?.notes ?? '', id, ecwId: String(a.ecwId), source: 'ecw',
      status: a.status === 'given' ? 'given' : 'scheduled',
      rxRead: a.rxRead ?? null,
      rxReadAt: a.justRead ? new Date().toISOString() : prev?.rxReadAt ?? '',
      fullRead: Boolean(a.fullRead || prev?.fullRead),
    });
    seenAppt.add(id);
    coveredDates.add(appt.date);
    result.apptUpserted++;
  }
  for (const a of existingAppt) {
    const inPull = covered ? a.date === covered.date && covered.columns.includes(a.column) : coveredDates.has(a.date);
    if (inPull && !seenAppt.has(a.id)) { await store.remove('appt', a.id); result.apptRemoved++; }
  }
  return result;
}
