import { getDemoNow, tallinnDate, addDays } from '../ehr/model.js';
import { weekdayOf, holidayOn, visitTypes, canBook, checkMove, templateSlots, isBooked } from '../ehr/outpatient.js';
import { imagingHospitals } from '../ehr/radiology.js';
import { freeTimes, slotTimes, imagingHospitalsFor, isProcedureStudy, studiesOf, studyResource, closedServiceStatuses, monitoringKind } from '../ehr/orders.js';
import { dialysisMoveProblem } from '../ehr/dialysis.js';
import { getStaffItems } from '../ehr/staff.js';
import { isAdmin } from '../ehr/care-teams.js';
import { hasRecordedDeath } from '../ehr/adt.js';
import { defaultPolicies, policyFor, cutoff, requestDeadline, fitsWindow, exchangeCycle } from '../ehr/reservations.js';

const iso = ms => new Date(ms).toISOString();
const validDay = day => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && addDays(day, 0) === day;
const clockTime = time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const bounded = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const active = row => ['Waiting', 'Offered', 'Reported'].includes(row.status);
const requestId = id => 'reservation:' + id;
const system = { id: 'system', name: 'EHIS' };

export function createReservations({ db, disclose, outpatient, orders, radiology, people, workspace, service, fields, fail, text, change, rowChange, audit, id, currentTime, saveConfig, canRead }) {
  const policies = () => JSON.parse(db.prepare("SELECT data FROM interface_config WHERE id='reservations'").get()?.data ?? 'null') ?? defaultPolicies;
  const pending = db.prepare("SELECT data FROM interop_rows WHERE ehr_text(data,'$.kind')='reservation' AND ehr_text(data,'$.status') IN ('Waiting','Offered','Reported') ORDER BY rowid");
  const requests = () => pending.all().map(row => JSON.parse(row.data));
  const now = () => Date.parse(getDemoNow());
  const invalid = () => fail(400, 'Check the reservation settings.');
  const stale = () => fail(409, 'This reservation changed. Refresh your appointments.');
  const unavailable = () => fail(409, 'This time is no longer available.');
  const log = entries => {
    for (const entry of entries) audit(entry, 'system', system, { ip: null, sessionId: null });
  };
  function update(before, status, extra = {}) {
    return rowChange({ ...before, ...extra, status, at: currentTime(), revision: before.revision + 1 }, before, 'reservation.' + status.toLowerCase());
  }
  function notify(b, event, start = null, until = null) {
    return rowChange({ id: id('RSN', 'reservation-notice'), kind: 'reservationNotice', patientId: b.patientId,
      label: b.label, event, previous: b.start, start, until, at: currentTime(), room: b.room, clinic: b.clinic, instructions: b.instructions },
    null, 'reservation.notified');
  }

  function admin(body, user) {
    if (!isAdmin(user)) fail(403, 'Only administrators can change reservation policies.');
    const before = policies();
    fields(body, ['version', 'maxCycle', 'working', 'offerHours', 'defaults', 'overrides']);
    if (body.version !== before.version) fail(409, 'Reservation policies changed. Refresh and try again.');
    if (!bounded(body.maxCycle, 2, 3) || typeof body.working !== 'boolean' || !bounded(body.offerHours, 1, 48)) invalid();
    const keys = new Set([...visitTypes, 'Dialysis']);
    for (const study of studiesOf(orders().config())) {
      keys.add(study.id);
      if (study.modality) keys.add(study.modality);
    }
    fields(body.overrides, [...keys]);
    for (const rule of [body.defaults, ...Object.values(body.overrides)]) {
      fields(rule, ['cancel', 'move', 'automatic', 'mode', 'exchange']);
      if (!bounded(rule.cancel, 0, 720) || !bounded(rule.move, rule.cancel, 720) || !bounded(rule.automatic, rule.move, 720)
        || !['staff', 'direct', 'automatic'].includes(rule.mode) || typeof rule.exchange !== 'boolean') invalid();
    }
    const after = { ...body, version: before.version + 1 };
    saveConfig.run('reservations', JSON.stringify(after));
    return change('reservation.policies', 'settings', 'reservations', '', before, after);
  }

  function imagingLocations(config, study, row) {
    const home = row.portalOrigin || row;
    const hospitalId = row.destinationId || home.hospitalId;
    const room = imagingHospitals.find(site => site.id === hospitalId)?.label;
    const transferable = row.source === 'Internal' && !isProcedureStudy(study)
      && ['Radiograph', 'CT', 'Ultrasound'].includes(study.modality);
    const sites = imagingHospitalsFor(config, study).flatMap(site => {
      if (site.id === home.hospitalId) return studyResource(study, config, home.machineId) ? [site] : [];
      if (!transferable) return [];
      const hours = config.imagingSites.find(item => item.label === site.label)?.portalHours;
      if (!hours) return [];
      const [from, to] = hours.split('-');
      return [{ ...site, from, to }];
    });
    return { hospitalId, room, home, sites };
  }

  // This projection intentionally omits clinical questions, results and other patients' data.
  function bookings(patientId, snapshot, book, rules) {
    const own = row => row.patientId === patientId;
    const record = snapshot.records.find(row => row.patient.id === patientId);
    if (!record || record.patient.mergedInto || hasRecordedDeath(record)) return [];
    const result = [];
    for (const row of snapshot.outpatient.appointments.filter(own)) {
      if (!isBooked(row)) continue;
      const minutes = (Date.parse(row.end) - Date.parse(row.start)) / 60000;
      const dialysis = row.clinic === 'Dialysis' && row.visitType === 'Procedure';
      const plans = (record.specialties || []).filter(item => item.kind === 'dialysisPlan' && item.status !== 'Entered in error');
      const existingWeek = dialysis && !plans.length;
      const movable = dialysis ? (existingWeek || plans.some(item => item.status === 'Active' && item.values.allowPatientBooking && item.values.to >= tallinnDate(getDemoNow())))
        && !record.specialties.some(item => item.kind === 'dialysisSession' && item.status !== 'Entered in error' && item.values.appointmentId === row.id)
        : ['Outpatient visit', 'Follow-up visit', 'Virtual visit', 'Consultation'].includes(row.visitType)
        && row.clinic !== 'Dialysis' && row.priority === 'Routine';
      result.push({ kind: 'visit', row, dialysis, existingWeek, patientId, id: row.id, start: row.start, minutes, label: row.visitType,
        room: row.room, clinic: row.clinic, instructions: row.instructions, movable, scheduled: row.status === 'Booked',
        rule: policyFor(rules, dialysis ? 'Dialysis' : row.visitType), match: dialysis ? 'dialysis:' + minutes : JSON.stringify([row.visitType, row.clinic, row.userId, row.deviceId, row.room, row.staffIds || [], minutes]) });
    }
    const studies = studiesOf(book.config);
    const imaging = getStaffItems({ role: 'radiology', ...snapshot, records: [record] });
    for (const row of [...book.serviceOrders.filter(own), ...book.imagingOrders.filter(own)]) {
      const isImage = !row.serviceId, start = isImage ? row.scheduledAt : row.plannedAt;
      if (!start || (row.destinationId && !row.portalOrigin) || (isImage ? row.status !== 'ordered' : closedServiceStatuses.includes(row.status))) continue;
      const study = studies.find(item => item.id === (row.serviceId || row.studyId));
      if (!study || monitoringKind(study.id)) continue;
      const minutes = row.minutes ?? study.minutes;
      const location = isImage ? imagingLocations(book.config, study, row) : {};
      const scheduled = isImage ? row.approvalState !== 'Awaiting approval' && (!!row.portalOrigin || imaging.some(item => item.imagingOrderId === row.id && item.status === 'Scheduled'))
        : ['Requested', 'Accepted'].includes(row.status);
      const movable = minutes === study.minutes && (!isImage || (!!location.home.machineId && location.sites.length > 0)) && (!row.priority || row.priority === 'Routine')
        && !row.additions?.length && !row.urgent;
      result.push({ kind: study.kind, row, patientId, study, id: row.id, start, minutes, label: study.label,
        clinic: study.unit, room: studyResource(study, book.config, row.machineId)?.label || '', ...location,
        instructions: row.instructions || book.config.services.find(item => item.id === study.id)?.instructions || study.instructions,
        scheduled, movable, rule: policyFor(rules, study.id, study.modality),
        match: JSON.stringify([study.kind, study.id, minutes, location.home?.machineId, row.contrast, row.region, row.exam, row.side, row.sedation, row.fields]) });
    }
    return result;
  }

  function actions(b, rules) {
    const enabled = b.scheduled && b.rule.mode !== 'staff';
    const cancelBy = cutoff(b.start, b.rule.cancel, rules.working);
    const moveBy = cutoff(b.start, b.rule.move, rules.working);
    const autoBy = cutoff(b.start, b.rule.automatic, rules.working);
    const canMove = enabled && b.movable && moveBy > now();
    const canAuto = canMove && b.rule.mode === 'automatic' && autoBy > now();
    return { canCancel: enabled && cancelBy > now(), canMove, canAuto, canExchange: canAuto && b.rule.exchange,
      moveBy: iso(moveBy), cancelBy: iso(cancelBy), autoBy: iso(autoBy), ...b.rule, working: rules.working };
  }

  function view(patientId, snapshot, appointments, rows) {
    const rules = policies(), items = bookings(patientId, snapshot, orders().book(), rules);
    for (const b of items.filter(item => item.scheduled && Date.parse(item.start) > now())) {
      const request = rows.find(row => row.id === requestId(b.id) && row.version === b.row.version && active(row));
      const info = { ...actions(b, rules), request: request && {
        revision: request.revision, status: request.status, windows: request.windows, auto: request.auto,
        notice: request.notice, exchange: request.exchange, offer: request.offer, until: request.until,
        expires: request.expires, location: request.location, reason: request.reason,
      } };
      if (b.sites) info.locations = b.sites.map(site => site.label);
      if (b.dialysis) {
        info.locations = locations(snapshot, b);
        info.existingWeek = b.existingWeek;
      }
      if (b.kind === 'visit') {
        appointments.find(item => item.id === b.id).reservation = info;
      } else {
        appointments.push({ id: b.id, visitType: b.label, study: true, start: b.start, end: iso(Date.parse(b.start) + b.minutes * 60000),
          hospitalId: b.hospitalId, scanner: b.row.machineLabel, version: b.row.version, status: 'Booked', instructions: b.instructions, clinic: b.clinic, room: b.room, reservation: info });
      }
    }
  }

  // Read the complete resource calendars, but assemble charts only for the participants.
  function context(ids) {
    const snapshot = { ...workspace([...new Set(ids)]), outpatient: outpatient.data() }, rules = policies(), book = orders().book();
    const items = [...new Set(ids)].flatMap(patientId => bookings(patientId, snapshot, book, rules));
    return { snapshot, book, rules, items, people: people(), holds: requests().filter(row => row.status === 'Offered' && Date.parse(row.until) > now()) };
  }
  const lookup = (ctx, patientId, id) => ctx.items.find(b => b.id === id && b.patientId === patientId && b.scheduled && Date.parse(b.start) > now());
  function resources(b, slot) {
    if (b.dialysis) return [slot.room];
    if (b.kind === 'visit') return [b.row.userId, b.row.deviceId, b.room].filter(Boolean);
    if (!b.sites) return [b.study.roomId || b.study.id];
    return [slot.hospitalId === b.home.hospitalId ? b.home.machineId : 'partner:' + slot.hospitalId + ':' + b.row.modality];
  }
  const overlaps = (at, minutes, other, length) => Date.parse(at) < Date.parse(other) + length * 60000 && Date.parse(other) < Date.parse(at) + minutes * 60000;
  function dialysisHolds() {
    const holds = requests().filter(row => row.status === 'Offered' && row.clinic === 'Dialysis' && Date.parse(row.until) > now());
    return slot => holds.some(row => row.room === slot.room && overlaps(slot.start, slot.slotMinutes ?? (Date.parse(slot.end) - Date.parse(slot.start)) / 60000, row.offer, row.minutes));
  }
  function locations(snapshot, b) {
    return [...new Set(snapshot.outpatient.templates.filter(row => row.status !== 'Removed' && row.clinic === 'Dialysis'
      && row.slotMinutes === b.minutes && row.validTo >= tallinnDate(getDemoNow())).map(row => row.room))];
  }
  function eligible(ctx, b, start, request, slot) {
    if (Date.parse(start) <= now() || (Date.parse(start) === Date.parse(b.start) && (!b.dialysis && !b.sites || slot.room === b.room))) return false;
    if (request?.location && request.location !== slot?.room) return false;
    if (b.dialysis) {
      const record = ctx.snapshot.records.find(item => item.patient.id === b.patientId);
      if (dialysisMoveProblem(record, ctx.snapshot.outpatient.appointments, b.row, start)) return false;
    }
    if (request && (!fitsWindow(request.windows, start, b.minutes) || cutoff(start, request.notice) <= now())) return false;
    if (cutoff(start, request?.auto ? b.rule.automatic : b.rule.move, ctx.rules.working) <= now()) return false;
    if (ctx.items.some(item => item.patientId === b.patientId && item.id !== b.id && overlaps(start, b.minutes, item.start, item.minutes))) return false;
    return !ctx.holds.some(row => row.bookingId !== b.id && row.resources.some(r => resources(b, slot).includes(r)) && overlaps(start, b.minutes, row.offer, row.minutes));
  }
  function vacated(ctx, other) {
    if (!other) return ctx;
    const without = rows => rows.filter(row => row.id !== other.id);
    const { snapshot, book } = ctx;
    return { ...ctx, snapshot: { ...snapshot, outpatient: { ...snapshot.outpatient, appointments: without(snapshot.outpatient.appointments) } },
      book: { ...book, serviceOrders: without(book.serviceOrders), imagingOrders: without(book.imagingOrders) } };
  }
  // One independent demo calendar per partner and modality. A timed referral
  // occupies capacity even when it isn't a patient-managed reservation.
  function partnerTimes(book, b, site, day) {
    if (weekdayOf(day) > 5 || holidayOn(day)) return [];
    const free = radiology.partnerAvailability(book, site.id, b.row.modality, b.minutes, b.id);
    const hours = { studyId: b.study.id, date: day, status: 'Open', from: site.from, to: site.to };
    return slotTimes(b.study, day, [hours]).filter(free);
  }
  function* choices(ctx, b, from, to, request, target) {
    const { snapshot, book } = ctx;
    const calendar = { ...snapshot.outpatient, staffEntries: snapshot.teamwork || [] };
    const templates = b.kind === 'visit' && calendar.templates.filter(row => row.clinic === b.clinic && row.slotMinutes === b.minutes
      && (b.dialysis || (row.userId === b.row.userId && row.room === b.room && (row.deviceId ?? null) === (b.row.deviceId ?? null))));
    const horizon = b.sites && addDays(tallinnDate(getDemoNow()), 90);
    if (horizon && to > horizon) to = horizon;
    for (let day = from; day <= to; day = addDays(day, 1)) {
      if (request && !request.windows.some(w => day >= w.from && day <= w.to && w.days.includes(weekdayOf(day)))) continue;
      if (templates) {
        for (const template of templates) for (const slot of templateSlots(template, day)) {
          if (target && (target.start !== slot.start || target.templateId !== template.id)) continue;
          if (!eligible(ctx, b, slot.start, request, slot)) continue;
          try {
            const checked = checkMove(b.row, slot, { user: service, records: snapshot.records, calendar, people: ctx.people, referrals: snapshot.referrals });
            if (!checked.warnings.length) yield { start: slot.start, templateId: template.id, ...(b.dialysis ? { room: slot.room } : {}) };
          } catch (error) { if (![400, 409].includes(error.status)) throw error; }
        }
      } else if (b.sites) {
        for (const site of b.sites) {
          if (target && (target.hospitalId ?? b.hospitalId) !== site.id) continue;
          if (request && (request.location ?? b.room) !== site.label) continue;
          const starts = site.id === b.home.hospitalId ? freeTimes(b.study, day, book, b.id, b.home.machineId) : partnerTimes(book, b, site, day);
          for (const start of starts) {
            if (target && target.start !== start) continue;
            const slot = { start, hospitalId: site.id, room: site.label };
            if (eligible(ctx, b, start, request, slot)) yield slot;
          }
        }
      } else {
        for (const start of freeTimes(b.study, day, book, b.id)) {
          if ((!target || target.start === start) && eligible(ctx, b, start, request)) yield { start };
        }
      }
    }
  }
  function available(ctx, b, target, request) {
    const day = tallinnDate(target.start);
    return choices(ctx, b, day, day, request, target).next().value;
  }
  function slots(patientId, bookingId, from) {
    const today = tallinnDate(getDemoNow());
    if (!validDay(from) || from < today || from > addDays(today, 365)) invalid();
    const ctx = context([patientId]), b = lookup(ctx, patientId, bookingId);
    if (!b) fail(404, 'The appointment was not found.');
    if (!actions(b, ctx.rules).canMove) stale();
    const to = addDays(from, 13);
    return { from, to, slots: [...choices(ctx, b, from, to)].sort((a, b) => a.start.localeCompare(b.start)) };
  }

  // Called under the same exclusive writer lock as staff scheduling. Never copy a
  // donor's clinical order, patient identity or referral into the recipient's chart.
  function save(ctx, b, slot, actor, reason) {
    const start = slot?.start ?? null;
    const user = { ...service, name: actor.name };
    let entries;
    if (b.kind === 'visit') {
      entries = slot
        ? outpatient.move(b.id, { start, templateId: slot.templateId, expectedVersion: b.row.version }, user, ctx.snapshot)
        : outpatient.mutate('POST', '/appointments/' + b.id + '/cancel', { expectedVersion: b.row.version, reason }, 'clinician', user, ctx.snapshot);
    } else if (b.kind === 'service') {
      entries = orders().saveServiceChange(b.row, { plannedAt: start, scheduledBy: user.name, fasting: null }, user, ctx.snapshot, 'schedule');
    } else {
      const destination = slot?.hospitalId || b.home.hospitalId;
      entries = [radiology.saveSchedule(b.row, start, b.home.machineId, b.study, ctx.book, user, destination)];
      if (slot && destination !== b.hospitalId) disclose(b.patientId, { ...actor, role: actor === system ? 'system' : 'portal' }, 'interface', slot.room);
    }
    if (reason) entries[0].cancellationReason = reason;
    return [...entries, notify(slot?.room ? { ...b, room: slot.room } : b, slot ? 'Moved' : 'Cancelled', start)];
  }

  function validate(request, b, rules) {
    const { windows, auto, exchange, notice } = request;
    if (typeof auto !== 'boolean' || typeof exchange !== 'boolean' || !bounded(notice, 0, 2160)
      || !Array.isArray(windows) || !bounded(windows.length, 1, 5)) invalid();
    const flags = actions(b, rules);
    if (!flags.canMove || (auto && !flags.canAuto) || (exchange && (!auto || !flags.canExchange))) stale();
    for (const w of windows) {
      fields(w, ['from', 'to', 'days', 'after', 'before']);
      if (!validDay(w.from) || !validDay(w.to) || w.from > w.to || w.to > addDays(tallinnDate(getDemoNow()), 365)
        || w.from < addDays(w.to, -365) || !clockTime(w.after) || !clockTime(w.before) || w.before <= w.after
        || !Array.isArray(w.days) || !w.days.length || w.days.length > 7 || w.days.some(day => !bounded(day, 1, 7))) invalid();
    }
    if (b.existingWeek) {
      const day = tallinnDate(b.start), monday = addDays(day, 1 - weekdayOf(day));
      if (windows.some(w => w.from < monday || w.to > addDays(monday, 6))) fail(400, 'Keep this dialysis session in its booked week.');
    }
    let expires;
    try { expires = requestDeadline(request, b, rules); } catch { invalid(); }
    if (expires <= now()) fail(400, 'Choose a later window with enough notice for the whole appointment.');
    return iso(expires);
  }

  function act(patientId, bookingId, action, body, actor) {
    const ctx = context([patientId]), b = lookup(ctx, patientId, bookingId);
    if (!b) fail(404, 'The appointment was not found.');
    const allowed = { move: ['start', 'templateId', 'room', 'hospitalId'], request: ['location', 'windows', 'auto', 'exchange', 'notice', 'revision'],
      withdraw: ['revision'], accept: ['revision'], report: ['reason'], cancel: ['reason'] };
    fields(body, ['expectedVersion', ...allowed[action]]);
    if (body.expectedVersion !== b.row.version) stale();
    const before = requests().find(row => row.bookingId === bookingId && row.patientId === patientId);
    const flags = actions(b, ctx.rules);
    if (action === 'cancel') {
      const reason = text(body.reason, 'Cancellation reason', 200);
      if (!flags.canCancel) fail(409, 'Online cancellation has closed. Contact the clinic or report that you cannot attend.');
      return save(ctx, b, null, actor, reason);
    }
    if (action === 'report' || action === 'request') {
      if (before?.status === 'Reported') stale();
      const saved = db.prepare('SELECT data FROM interop_rows WHERE id=?').get(requestId(bookingId));
      const prior = saved ? JSON.parse(saved.data) : null;
      const entry = { kind: 'reservation', id: requestId(bookingId), patientId, bookingId, label: b.label, clinic: b.clinic,
        version: b.row.version, start: b.start, at: currentTime(), revision: (prior?.revision || 0) + 1 };
      if (action === 'report') {
        if (flags.canCancel) stale();
        return rowChange({ ...entry, status: 'Reported', reason: text(body.reason, 'Reason', 200) }, prior, 'reservation.reported');
      }
      if ((body.revision ?? 0) !== (before?.revision ?? 0)) stale();
      const { windows, auto, exchange, notice } = body;
      const options = b.dialysis ? locations(ctx.snapshot, b) : b.sites?.map(site => site.label);
      const location = options ? body.location ?? b.room : null;
      if (options ? !options.includes(location) : body.location !== undefined) invalid();
      const expires = validate({ windows, auto, exchange, notice }, b, ctx.rules);
      return rowChange({ ...entry, location, windows, auto, exchange, notice, expires, status: 'Waiting', created: entry.at }, prior, 'reservation.requested');
    }
    if (action === 'withdraw' || action === 'accept') {
      if (!before || body.revision !== before.revision || before.version !== b.row.version) stale();
      if (action === 'withdraw') return update(before, 'Withdrawn');
      if (before.status !== 'Offered' || Date.parse(before.until) <= now() || Date.parse(before.expires) <= now()) stale();
    }
    if (!flags.canMove) stale();
    const target = action === 'accept' ? { start: before.offer, templateId: before.templateId, hospitalId: before.hospitalId } : body;
    if (typeof target.start !== 'string' || !Number.isFinite(Date.parse(target.start)) || iso(Date.parse(target.start)) !== target.start
      || (target.hospitalId !== undefined && (!b.sites || typeof target.hospitalId !== 'string'))
      || (b.kind === 'visit' ? typeof target.templateId !== 'string' : target.templateId !== undefined)) invalid();
    const slot = available(ctx, b, target, action === 'accept' ? before : null);
    if (!slot || (body.room !== undefined && body.room !== slot.room)) unavailable();
    const changes = save(ctx, b, slot, actor);
    if (before) changes.push(update(before, 'Completed'));
    return changes;
  }

  function resolve(body, user, snapshot) {
    fields(body, ['patientId', 'bookingId', 'revision']);
    if (!canBook(user) || !canRead(user, body.patientId, snapshot)) fail(403, 'Open this patient’s chart with a reason for access first.');
    const row = requests().find(item => item.patientId === body.patientId && item.bookingId === body.bookingId);
    if (!row || row.revision !== body.revision) stale();
    return [update(row, 'Resolved'), notify(row, 'Resolved')];
  }

  // Rebuild occupancy after every move. A newly released time may serve a
  // request already considered earlier in this pass. Each pass closes a request.
  function reconcile() {
    for (;;) {
      const rows = requests();
      if (!rows.length) return;
      const ctx = context(rows.map(row => row.patientId));
      const waiting = [];
      for (const row of rows) {
        const b = lookup(ctx, row.patientId, row.bookingId);
        if (!b || b.row.version !== row.version || b.start !== row.start) {
          log([update(row, 'Closed'), notify(row, 'Closed')]);
          continue;
        }
        if (row.status === 'Reported') continue;
        const flags = actions(b, ctx.rules);
        const expires = Math.min(Date.parse(row.expires), requestDeadline(row, b, ctx.rules));
        if ((b.sites && !b.sites.some(site => site.label === (row.location ?? b.room))) || expires <= now() || !flags.canMove || (row.auto && !flags.canAuto)) {
          log([update(row, 'Expired'), notify(b, 'Expired')]);
          continue;
        }
        if (row.status === 'Offered') {
          if (Date.parse(row.until) > now() && available(ctx, b, { start: row.offer, templateId: row.templateId, hospitalId: row.hospitalId }, row)) continue;
          log([update(row, 'Expired'), notify(b, 'Expired')]);
          continue;
        }
        let stored = row;
        if (expires < Date.parse(row.expires)) {
          const adjusted = update(row, 'Waiting', { expires: iso(expires) });
          log([adjusted]);
          stored = adjusted.after;
        }
        waiting.push({ ...stored, stored, b });
      }
      waiting.sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
      const exchanges = waiting.filter(row => row.exchange && row.auto && row.b.rule.exchange);
      let moved = false;
      for (const request of waiting) {
        const { b } = request;
        const from = request.windows.map(w => w.from).sort()[0], to = request.windows.map(w => w.to).sort().at(-1);
        const today = tallinnDate(getDemoNow());
        const slot = choices(ctx, b, from < today ? today : from, to, request).next().value;
        const stored = request.stored;
        if (slot) {
          if (request.auto) {
            log([...save(ctx, b, slot, system), update(stored, 'Completed')]);
            moved = true;
            break;
          }
          const until = iso(Math.min(Date.parse(request.expires), cutoff(slot.start, b.rule.move, ctx.rules.working),
            cutoff(slot.start, request.notice), now() + ctx.rules.offerHours * 3600000));
          const offer = update(stored, 'Offered', { offer: slot.start, templateId: slot.templateId, hospitalId: slot.hospitalId, resources: resources(b, slot), room: slot.room || b.room, minutes: b.minutes, until });
          log([offer, notify({ ...b, room: slot.room || b.room }, 'Offered', slot.start, until)]);
          ctx.holds.push(offer.after);
          continue;
        }
        if (!exchanges.includes(request)) continue;
        const target = donor => ({ start: donor.b.start, hospitalId: donor.b.hospitalId, templateId: donor.b.row.templateId, room: donor.b.room });
        const accepts = (row, donor) => row.b.match === donor.b.match && fitsWindow(row.windows, donor.start, row.b.minutes)
          && available(vacated(ctx, donor.b), row.b, target(donor), row);
        const cycle = exchangeCycle(request, exchanges, accepts, ctx.rules.maxCycle);
        if (!cycle) continue;
        for (const [index, row] of cycle.entries()) {
          const donor = cycle[(index + 1) % cycle.length];
          const changes = save(vacated(ctx, donor.b), row.b, target(donor), system);
          log([...changes, update(row.stored, 'Completed', { cycleSize: cycle.length })]);
        }
        moved = true;
        break;
      }
      if (!moved) return;
    }
  }

  return { policies, admin, view, slots, act, reconcile, resolve, dialysisHolds };
}
