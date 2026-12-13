import { t } from './i18n.js';
import { h, icon } from './views.js';

// A temporary modal above the original form. The camera never owns or submits that form.
export async function openCamera(target, onPhoto) {
  const panel = document.createElement('dialog');
  panel.className = 'camera-dialog';
  panel.setAttribute('aria-labelledby', 'camera-title');
  panel.innerHTML = `<div class="dialog-header compact-dialog-header spread">
    <h2 id="camera-title">${h(onPhoto ? t('Take photo') : t('Scan with camera'))}</h2>
    <button type="button" class="close-button" aria-label="${h(t('Close dialog'))}">${icon('close')}</button>
  </div><div class="dialog-body">
    <p class="small" role="status">${h(t('Allow camera access to continue.'))}</p>
    <video muted playsinline hidden></video>
  </div>${onPhoto ? `<div class="dialog-footer"><button type="button" class="primary-button" disabled>${icon('camera')}${h(t('Take photo'))}</button></div>` : ''}`;
  const video = panel.querySelector('video'), status = panel.querySelector('p'), shutter = panel.querySelector('.primary-button');
  const parent = target.closest('dialog'), page = document.documentElement;
  const events = new AbortController(), options = { signal: events.signal };
  let stream, timer;
  function stop() {
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    if (shutter) shutter.disabled = true;
  }
  function close() {
    stop();
    observer.disconnect();
    events.abort();
    panel.close();
    panel.remove();
  }
  function active() {
    return panel.open && target.isConnected && !target.disabled && (!parent || parent.open)
      && !document.hidden && !page.hasAttribute('data-staff-screen');
  }
  function fail(error) {
    stop();
    status.hidden = false;
    status.textContent = error?.name === 'NotAllowedError'
      ? t('Camera access was denied. Check your browser permissions.')
      : t('Camera unavailable. Check that the camera is connected and free to use.');
  }
  const observer = new MutationObserver(() => { if (!active()) close(); });
  observer.observe(page, { attributes: true, attributeFilter: ['data-staff-screen'], childList: true, subtree: true });
  parent?.addEventListener('close', close, options);
  window.addEventListener('pagehide', close, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); }, options);
  panel.addEventListener('close', close, options);
  panel.querySelector('.close-button').onclick = close;
  document.body.append(panel);
  panel.showModal();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: onPhoto ? 1920 : 1280 } },
    });
    // Permission may arrive after dismissal, navigation or session lock.
    if (!active()) return close();
    stream.getVideoTracks()[0].addEventListener('ended', fail, options);
    video.muted = true;
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (!active()) return close();
    if (onPhoto) {
      status.hidden = true;
      shutter.disabled = false;
      shutter.onclick = () => {
        if (!active()) return close();
        try { onPhoto(video); close(); } catch { fail(); }
      };
      return;
    }
    // Lazy and same-origin, including browsers with no native BarcodeDetector.
    await import('./vendor/zxing.js');
    const { BrowserMultiFormatReader, NotFoundException } = globalThis.ZXing;
    const reader = new BrowserMultiFormatReader();
    status.textContent = t('Center one barcode in the preview.');
    function scan() {
      if (!active()) return close();
      let code;
      try { code = reader.decode(video).getText(); }
      catch (error) { if (!(error instanceof NotFoundException)) return fail(error); }
      if (code) {
        // Never silently truncate a payload or let a multiline code collapse into a different identifier.
        if (!code.trim() || /[\r\n\0]/.test(code) || code.length > (target.maxLength < 0 ? 300 : target.maxLength)) {
          stop();
          status.textContent = t('This code does not fit the field. Check the label and try again.');
          return;
        }
        close();
        target.value = code;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      timer = setTimeout(scan, 180);
    }
    scan();
  } catch (error) { fail(error); }
}

export function installCameraScans() {
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-scan-camera]');
    if (button) openCamera(button.parentElement.querySelector('input'));
  });
}
