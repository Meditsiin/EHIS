import { t } from './i18n.js';
import { h, icon, field, value, scanField } from './views.js';
import { staffPicker, setStaffPickerValues } from './staff-search.js';

// The bedside second checker confirms in the same dialog without the signed-in user signing out: with a tap of their own
// access card (desk readers type the number; Web NFC where the device has it), with ID-card or Smart-ID where sign-in offers
// them (demo stand-ins), or with their own password. A card tap also chooses the checker. The confirmation gives a
// single-use token for that checker and user; the save sends the token, else the password. Changing the checker clears it.
const methods = [['smart-id', 'Smart-ID', 'smartId'], ['id-card', 'ID-card', 'idCard'], ['card', 'Tap card (demo)', 'idCard']];
let api, session = () => null;

const choices = enabled => session()?.eidStandIns ? methods.map(([method, label, symbol]) => `<button type="button" class="secondary-button" data-second-method="${method}"${enabled ? '' : ' disabled'}>${icon(symbol)}${h(t(label))}</button>`).join('') : '';
const methodLabel = method => t(method === 'card' ? 'Access card' : methods.find(([id]) => id === method)?.[1] || method);
const surfaceOf = box => box.closest('dialog, form, body');
const checkerName = box => surfaceOf(box).querySelector(`#${CSS.escape(box.dataset.secondCheck)}-search`)?.value || '';
const passwordOf = box => surfaceOf(box).querySelector(`#${CSS.escape(box.dataset.secondCheck)}-password`);
const nfc = () => typeof globalThis.NDEFReader === 'function';

export function secondCheckField(id, label, people) {
  const card = scanField(`${id}-card`, 'Tap the access card', { placeholder: 'Tap the reader or type the number', attributes: `type="password" data-second-card="${h(id)}"` });
  const reader = nfc() ? `<button type="button" class="secondary-button" data-second-nfc="${h(id)}">${icon('idCard')}${h(t('Read the card with this device'))}</button>` : '';
  const confirm = `<div class="second-check" data-second-check="${h(id)}" role="group" aria-label="${h(t('The second checker confirms with'))}">${choices(false)}</div>`;
  return `${staffPicker(id, label, people, null)}${card}${reader}${confirm}${field('Second checker password', `<input id="${h(id)}-password" type="password" autocomplete="off"/>`)}`;
}
export function secondCheckValues(id) {
  const secondCheckerId = value(id), token = globalThis.document?.querySelector(`[data-second-check="${CSS.escape(id)}"]`)?.dataset.token;
  if (!secondCheckerId) return {};
  return token ? { secondCheckerId, secondCheckToken: token } : { secondCheckerId, secondPassword: value(id + '-password') };
}
export const secondCheckConfirmed = id => Boolean(value(id) && (globalThis.document?.querySelector(`[data-second-check="${CSS.escape(id)}"]`)?.dataset.token || value(id + '-password')));

function reset(box, enabled, error = '') {
  for (const key of ['method', 'challenge', 'code', 'token']) delete box.dataset[key];
  const password = passwordOf(box);
  if (password) password.disabled = false;
  box.innerHTML = choices(enabled) + (error ? `<span class="small mc-bad" role="alert">${h(t(error))}</span>` : '');
}
function confirmed(box, method, token) {
  box.dataset.token = token;
  const password = passwordOf(box);
  if (password) { password.value = ''; password.disabled = true; }
  box.innerHTML = `<span class="small mc-ok" role="status">✓ ${h(t('Confirmed: {name} · {method}', { name: checkerName(box), method: methodLabel(method) }))}</span>`;
}
// One tap identifies the checker and confirms: with no checker chosen it chooses them; a colleague's card for another checker is refused.
async function tap(box, cardNumber) {
  const id = box.dataset.secondCheck, checkerId = value(id), input = surfaceOf(box).querySelector(`#${CSS.escape(id)}-card`);
  if (!cardNumber || box.getAttribute('aria-busy') === 'true') return;
  box.setAttribute('aria-busy', 'true');
  try {
    const data = await api('second-check', { method: 'card', cardNumber, ...(checkerId ? { checkerId } : {}) });
    if (value(id) !== checkerId) return;
    if (!checkerId) setStaffPickerValues(surfaceOf(box), id, [data.checkerId]);
    confirmed(box, 'card', data.secondCheckToken);
  } catch (error) { reset(box, Boolean(checkerId), error.message); }
  finally { box.removeAttribute('aria-busy'); if (input) input.value = ''; }
}
const prompt = (box, text) => {
  box.innerHTML = `<span class="small" role="status">${h(text)}</span><button type="button" class="secondary-button" data-second-confirm>${h(t('Confirm (demo)'))}</button><button type="button" class="text-button" data-second-cancel>${h(t('Cancel'))}</button>`;
  box.querySelector('[data-second-confirm]').focus();
};

export function installSecondChecks(surfaces, request, currentSession) {
  api = request; session = currentSession;
  for (const surface of surfaces) {
    surface.addEventListener('change', event => {
      const box = event.target.matches?.('[data-staff-value]') && surface.querySelector(`[data-second-check="${CSS.escape(event.target.dataset.staffValue)}"]`);
      if (box) reset(box, Boolean(event.target.value));
    });
    surface.addEventListener('click', async event => {
      const button = event.target.closest?.('[data-second-method], [data-second-confirm], [data-second-cancel]'), box = button?.closest('[data-second-check]');
      if (!box || button.disabled || box.getAttribute('aria-busy') === 'true') return;
      const checkerId = value(box.dataset.secondCheck), name = checkerName(box);
      if (button.hasAttribute('data-second-cancel')) { reset(box, Boolean(checkerId)); box.querySelector('button')?.focus(); return; }
      if (!checkerId) return;
      const method = button.dataset.secondMethod || box.dataset.method;
      box.dataset.method = method;
      if (method === 'id-card' && button.dataset.secondMethod) return prompt(box, t('{name}: insert the ID-card and enter PIN1 (demo).', { name }));
      box.setAttribute('aria-busy', 'true');
      try {
        const data = await api('second-check', { checkerId, method, ...(box.dataset.challenge ? { challengeId: box.dataset.challenge, verificationCode: box.dataset.code, confirmed: true } : {}) });
        if (value(box.dataset.secondCheck) !== checkerId) return;
        if (data.challengeId) { Object.assign(box.dataset, { challenge: data.challengeId, code: data.verificationCode }); return prompt(box, t('Verification code {code}: {name} confirms on their phone.', { code: data.verificationCode, name })); }
        confirmed(box, method, data.secondCheckToken);
      } catch (error) { reset(box, true, error.message); }
      finally { box.removeAttribute('aria-busy'); }
    });
    // A desk reader types the card number and Enter; Enter must not save the dialog's form.
    surface.addEventListener('keydown', event => {
      const input = event.key === 'Enter' && event.target.closest?.('[data-second-card]');
      if (!input) return;
      event.preventDefault();
      const box = surface.querySelector(`[data-second-check="${CSS.escape(input.dataset.secondCard)}"]`);
      if (box) tap(box, input.value.trim());
    });
    // Web NFC (Android Chrome): the card's serial number is the number an administrator registered.
    surface.addEventListener('click', async event => {
      const button = event.target.closest?.('[data-second-nfc]'), box = button && surface.querySelector(`[data-second-check="${CSS.escape(button.dataset.secondNfc)}"]`);
      if (!box) return;
      const stop = new AbortController();
      try {
        const reader = new globalThis.NDEFReader();
        reader.addEventListener('reading', ({ serialNumber }) => { stop.abort(); tap(box, serialNumber); }, { once: true });
        await reader.scan({ signal: stop.signal });
        box.innerHTML = `<span class="small" role="status">${h(t('Hold the card to the back of the device.'))}</span>`;
        setTimeout(() => { if (stop.signal.aborted) return; stop.abort(); if (!box.dataset.token) reset(box, Boolean(value(box.dataset.secondCheck))); }, 30000);
      } catch (error) { reset(box, Boolean(value(box.dataset.secondCheck)), error.message); }
    });
  }
}
