import { t } from './i18n.js';

// The only cross-tab value is an opaque session label. The server requires its own cookie.
const endingKey = 'ehis.staff.ending';
const loginKey = 'ehis.staff.login';
const draftOwner = 'ehis.staff.draftOwner';
function stored(storage, key) {
  try { return window[storage].getItem(key); } catch { return null; }
}
function remember(storage, key, value) {
  try { window[storage].setItem(key, value); } catch { /* Storage can be disabled. */ }
}

export function staffSession({ state, api, flushChatDraft, clearNoteDrafts, closeDialog, restore, resumeView, root, dialog, chart, summaryProbe }) {
  const page = document.documentElement;
  // A retry button outside a previously open modal would be inert.
  const screen = document.getElementById('staff-screen-template').content.firstElementChild;
  screen.addEventListener('cancel', event => event.preventDefault());
  const message = screen.querySelector('p'), retry = screen.querySelector('button');
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ehis.staff') : null;
  let sessionId, accessVersion, timer, deadline = 0, lastPing = 0, lastCheck = 0;
  let revision = 0, ending = false, pendingNavigation = null;
  let wasHidden = document.hidden;
  let workspaceTag, request, workspaceRevision = 0;
  let editorRange = null;
  const locked = () => page.hasAttribute('data-staff-screen');
  function cancelCheck() {
    ++revision;
    request?.abort();
    request = null;
  }
  function cover(text = '', again = null) {
    cancelCheck();
    // Clicking Retry can move the selection out of a rich-text editor.
    if (!locked() && document.activeElement?.isContentEditable) {
      const selection = document.getSelection();
      if (selection?.rangeCount && document.activeElement.contains(selection.anchorNode)) {
        editorRange = selection.getRangeAt(0).cloneRange();
      }
    }
    // Reserve only the space an existing non-overlay scrollbar already occupied.
    if (!locked()) page.setAttribute('data-staff-screen', window.innerWidth > page.clientWidth ? 'gutter' : '');
    const status = text && t(text);
    if (message.textContent !== status) message.textContent = status;
    if (again) retry.textContent = t('Retry connection');
    retry.hidden = !again;
    retry.onclick = again;
    if (!screen.open) {
      document.body.append(screen);
      screen.showModal();
    }
    if (again) retry.focus();
  }
  function reset(signedOut = true) {
    // Keep only the settings destination across an access refresh in this same session.
    const resumeSettings = !signedOut && state.module === 'admin' && root.querySelector('[data-admin-view="settings"][aria-pressed="true"]');
    ending = true;
    clearTimeout(timer);
    cover();
    editorRange = null;
    page.setAttribute('data-staff-reset', '');
    state.currentUser = null;
    state.backendReady = false;
    if (dialog.open) closeDialog(true);
    clearNoteDrafts();
    root.replaceChildren();
    dialog.replaceChildren();
    document.getElementById('announcer').textContent = '';
    history.replaceState(signedOut ? { staffSignedOut: true } : resumeSettings ? { settingsSession: sessionId } : null, '', location.pathname);
  }
  // Start with a new JS realm so cached forms, results and patient selections cannot
  // be reused by the next account. Never replay a request with the new identity.
  function restart(signedOut = true) {
    reset(signedOut);
    window.location.reload();
  }
  function resumeSignOut(info) {
    if (!info?.sessionId || (stored('localStorage', endingKey) !== info.sessionId && history.state?.staffLogout !== info.sessionId)) return false;
    sessionId = info.sessionId;
    end();
    return true;
  }
  async function end() {
    if (!sessionId) return;
    const draft = !ending && flushChatDraft?.();
    if (!ending) {
      reset();
      history.replaceState({ staffSignedOut: true, staffLogout: sessionId }, '', location.pathname);
      remember('localStorage', endingKey, sessionId);
      channel?.postMessage({ action: 'closing', sessionId });
    }
    cover('Signing out…');
    try {
      // Hide the workspace immediately, then finish the outgoing profile's draft before ending its session.
      if (draft) await draft;
      await api('session/end', {});
    } catch (error) {
      if (error.status !== 401 && error.data?.code !== 'session_changed') {
        cover('Sign-out could not be confirmed. Keep the workstation locked and retry.', end);
        return;
      }
    }
    channel?.postMessage({ action: 'closed', sessionId });
    try { if (localStorage.getItem(endingKey) === sessionId) localStorage.removeItem(endingKey); } catch { /* No storage. */ }
    window.location.reload();
  }
  function expired(data) {
    if (!ending && sessionId && ['signed_out', 'signin_required', 'session_changed'].includes(data?.code)) restart();
  }
  function accept(info) {
    if (ending) return false;
    if (!info?.sessionId || (sessionId && (sessionId !== info.sessionId || accessVersion !== info.accessVersion))) {
      restart(!info?.sessionId || sessionId !== info.sessionId);
      return false;
    }
    if (!sessionId && stored('sessionStorage', draftOwner) !== info.sessionId) {
      clearNoteDrafts();
      remember('sessionStorage', draftOwner, info.sessionId);
    }
    sessionId = info.sessionId;
    accessVersion = info.accessVersion;
    if (resumeSignOut(info)) return false;
    if (info.serverNow < lastCheck) return true;
    lastCheck = info.serverNow;
    const remaining = info.expiresAt - info.serverNow;
    if (!(remaining > 0)) { end(); return false; }
    deadline = Date.now() + remaining;
    clearTimeout(timer);
    timer = setTimeout(() => refresh(), remaining);
    return true;
  }
  // Ordinary tab switches validate in place. History, expiry and failed checks
  // keep the workspace covered until the latest server response confirms access.
  async function refresh(navigation = null, { background = false } = {}) {
    if (!sessionId || ending) return;
    if (navigation) pendingNavigation = navigation;
    if (background && !locked() && !pendingNavigation && Date.now() < deadline) cancelCheck();
    else cover();
    const current = revision;
    if (document.hidden) return;
    const showStatus = locked() && setTimeout(() => {
      if (current === revision && !document.hidden) message.textContent = t('Checking your access…');
    }, 250);
    request = new AbortController();
    try {
      // Always ask the server. An unchanged workspace only needs a session response.
      const before = workspaceRevision;
      const known = pendingNavigation ? null : workspaceTag;
      const headers = { 'X-EHR-Workspace-Check': pendingNavigation ? 'navigate' : 'access' };
      if (known) headers['X-EHR-Workspace-Version'] = known;
      const data = await api('workspace', undefined, 'GET', headers, 'json', request.signal);
      if (current !== revision || document.hidden || ending || !accept(data.session)) return;
      if (before !== workspaceRevision) return refresh(null, { background });
      if (data.unchanged && !known) throw new Error('Missing workspace');
      if (!data.unchanged) {
        if (!restore(data, pendingNavigation)) { restart(false); return; }
        workspaceTag = data.workspaceTag;
      }
      if (current === revision && !ending && locked()) {
        // Make the previous focus target available to the browser as it closes the modal.
        page.removeAttribute('data-staff-screen');
        screen.close();
        screen.remove();
        if (!pendingNavigation && editorRange && document.activeElement?.isContentEditable &&
            document.activeElement.contains(editorRange.commonAncestorContainer)) {
          const selection = document.getSelection();
          selection.removeAllRanges();
          selection.addRange(editorRange);
        }
        editorRange = null;
        pendingNavigation = null;
      }
      if (current === revision && !ending) resumeView();
    } catch {
      if (current === revision && !ending) cover('Access could not be confirmed. Your workspace is hidden.', () => refresh());
    } finally {
      clearTimeout(showStatus);
      if (current === revision) request = null;
    }
  }
  async function check(active = false) {
    if (!sessionId || ending || locked() || document.hidden || (request && !active)) return;
    const current = revision;
    try {
      const selected = chart();
      const headers = selected ? { 'X-EHIS-Chart': selected } : {};
      const probe = selected && summaryProbe?.();
      if (probe) headers['X-EHIS-Summary'] = probe.header;
      const info = active ? await api('session/activity', {}, 'POST', headers) : await api('session/status', undefined, 'GET', headers);
      if (current !== revision || ending) return;
      if (!info.authenticated) restart();
      else if (info.chartAccess === false && selected === chart()) restart(false);
      else if (accept(info) && selected === chart() && info.summary) probe?.receive(info.summary);
    } catch {
      if (current === revision && !ending) refresh();
    }
  }
  function activity(event) {
    if (!sessionId || ending || locked() || document.hidden || !event.isTrusted) return;
    const now = Date.now();
    if (now >= deadline) {
      event.preventDefault();
      event.stopImmediatePropagation();
      refresh();
      return;
    }
    if (now - lastPing >= 15000) { lastPing = now; check(true); }
  }
  function signedIn() {
    if (!sessionId || ending) return;
    remember('localStorage', loginKey, sessionId);
    channel?.postMessage({ action: 'login', sessionId });
  }
  function boundary(event) {
    if (!sessionId) return;
    if (event.action === 'login' && event.sessionId !== sessionId && !ending) {
      // Recheck with the server, including when a delayed signal belongs to an older login.
      refresh();
      return;
    }
    if (event.sessionId !== sessionId) return;
    if (event.action === 'closing' && !ending) {
      reset();
      cover('Signing out…', end);
    } else if (event.action === 'closed') restart();
  }
  channel?.addEventListener('message', event => boundary(event.data));
  window.addEventListener('storage', event => {
    if (event.key === loginKey && event.newValue) boundary({ action: 'login', sessionId: event.newValue });
    if (event.key === endingKey && event.newValue === sessionId) boundary({ action: 'closing', sessionId });
    if (event.key === endingKey && event.oldValue === sessionId && !event.newValue && ending && !channel) restart();
  });
  window.addEventListener('focus', () => check());
  window.addEventListener('pagehide', () => { if (sessionId && !ending) cover(); }, true);
  window.addEventListener('pageshow', event => {
    if (event.persisted && !document.hidden && locked() && !request) refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden === wasHidden) return;
    wasHidden = document.hidden;
    if (wasHidden) cancelCheck();
    else refresh(null, { background: true });
  }, true);
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input']) {
    document.addEventListener(type, activity, { capture: true, passive: false });
  }
  // Background checks do not count as staff activity.
  setInterval(() => check(), 15000);
  return { accept, signedIn, end, resumeSignOut, expired, refresh, locked,
    workspaceChanged(tag) { workspaceTag = tag; workspaceRevision++; },
    chartChanged(covered) { if (!covered) workspaceTag = undefined; workspaceRevision++; },
    get revision() { return revision; }, get ending() { return ending; }, get id() { return sessionId; } };
}
