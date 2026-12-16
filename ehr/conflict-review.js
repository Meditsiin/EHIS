import { h } from './views.js';
import { t, recordText } from './i18n.js';

// Only compare fields the editor owns. Lists such as ordered diagnoses are
// atomic unless the caller supplies a finer-grained projection.
export function changedFields(base, mine, saved) {
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return Object.keys(mine).filter(key => !equal(base[key], saved[key]) && !equal(mine[key], saved[key]))
    .map(key => ({ key, mine: mine[key], saved: saved[key], overlap: !equal(base[key], mine[key]) }));
}

const fieldLabel = key => t(key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase()));
function display(value) {
  if (value == null || value === '') return '&ndash;';
  if (typeof value === 'boolean') return h(t(value ? 'Yes' : 'No'));
  if (Array.isArray(value)) return value.map(display).join(', ');
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) =>
    `<div><strong>${h(fieldLabel(key))}</strong> ${display(item)}</div>`).join('');
  return h(recordText(String(value)));
}

// Read-only fallback for versioned workflows with a server-provided current
// record. Never display unrelated fields or replay a clinical command.
export function submittedFields(mine, saved) {
  const changes = [];
  function compare(input, current, prefix) {
    for (const key of Object.keys(input)) {
      if (/^(?:expectedVersion|patientId|id)$|password|token|signature|secret|pinCode/i.test(key) || !Object.hasOwn(current, key)) continue;
      const local = input[key], remote = current[key];
      if (JSON.stringify(local) === JSON.stringify(remote)) continue;
      const label = prefix ? prefix + ' · ' + key : key;
      if (local && remote && typeof local === 'object' && typeof remote === 'object' && !Array.isArray(local) && !Array.isArray(remote)) {
        compare(local, remote, label);
      } else if ([local, remote].every(value => value == null || typeof value !== 'object' ||
        (Array.isArray(value) && value.every(item => typeof item !== 'object')))) {
        changes.push({ key: label, mine: local, saved: remote });
      }
    }
  }
  compare(mine, saved, '');
  if (!Object.hasOwn(mine, 'status') && typeof saved.status === 'string') {
    changes.push({ key: 'status', mine: undefined, saved: saved.status });
  }
  return changes;
}

// Keep the version attached to the form, not the current workspace. A
// refreshed chart must never silently advance an editor's write precondition.
export function versionedEditor({ original, panel, read, project, labels, write, canApply, afterReview, renderValue }) {
  let base = original, pending = false;
  function review(latest) {
    if (!latest || base?.id !== latest.id || !panel.isConnected) return;
    pending = true;
    const mine = read();
    const changes = changedFields(project(base), mine, project(latest));
    const allowed = !canApply || canApply(latest, base);
    const description = [latest.updatedBy || latest.signedBy || latest.author, t('Revision {number}', { number: latest.version }),
      t(allowed ? 'Review the saved changes. For sections you both edited, choose which text or selection to keep.'
        : 'This record is closed for editing. Your inputs remain available to copy.')].filter(Boolean).join(' · ');
    showConflictReview(panel, { changes, labels, description, renderValue: renderValue && ((...args) => renderValue(...args, latest)), choose: true,
      apply: !allowed ? null : accepted => {
        // Edits can continue while the comparison is on screen.
        if (JSON.stringify(read()) !== JSON.stringify(mine)) return review(latest);
        if (write(accepted, latest) === false) return;
        base = latest;
        pending = false;
        panel.replaceChildren();
        panel.hidden = true;
        afterReview?.();
      } });
  }
  return {
    get current() { return base; },
    get pending() {
      if (pending) panel.scrollIntoView({ block: 'center' });
      return pending;
    },
    review,
  };
}

// Field adapters may supply escaped rich text or specialized controls.
// Applying a review updates the form only. Saving remains a separate action.
export function showConflictReview(panel, { changes, labels = {}, description = '', renderValue, apply, action, choose = false }) {
  panel.classList.add('note-conflict');
  panel.hidden = false;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', t('A newer version was saved'));
  panel.innerHTML = `<h3>${h(t('A newer version was saved'))}</h3><p>${h(description)}</p>`
    + changes.map(({ key, saved, mine, overlap }, i) => `<fieldset><legend>${h(labels[key] ? t(labels[key]) : fieldLabel(key))}</legend>
      <div class="conflict-comparison">${[['mine', 'My changes', mine], ['saved', 'Saved version', saved]].map(([side, label, value]) =>
        `<div><label class="check-row">${choose && overlap && apply ? `<input type="radio" name="review-${i}" value="${side}">` : ''}<strong>${h(t(label))}</strong></label>
        <div>${renderValue?.(key, value, side) ?? display(value)}</div></div>`).join('')}</div></fieldset>`).join('')
    + (apply ? `<p hidden role="alert"></p><button type="button" class="secondary-button" data-apply-review>${h(t(action || 'Apply reviewed changes'))}</button>` : '');
  panel.querySelector('[data-apply-review]')?.addEventListener('click', event => {
    const accepted = [];
    for (const [i, change] of changes.entries()) {
      const choice = panel.querySelector(`[name="review-${i}"]:checked`);
      if (choose && change.overlap && !choice) {
        const notice = panel.querySelector('[role="alert"]');
        notice.hidden = false;
        notice.textContent = t('Choose a version for each conflicting section.');
        panel.querySelector(`[name="review-${i}"]`).focus();
        return;
      }
      if (choice?.value !== 'mine') accepted.push(change);
    }
    apply(accepted, event.currentTarget);
  });
  panel.scrollIntoView({ block: 'center' });
}
