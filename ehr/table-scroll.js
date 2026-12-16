// A native scrollbar can be hidden by the OS or below the viewport.
export function installTableScroll(scroller, { onRelease, onResize } = {}) {
  const bar = scroller.previousElementSibling;
  const distance = () => scroller.scrollWidth - scroller.clientWidth;
  const sync = () => {
    bar.hidden = !distance();
    bar.max = distance();
    bar.style.setProperty('--thumb', Math.max(32, scroller.clientWidth ** 2 / scroller.scrollWidth) + 'px');
    bar.value = scroller.scrollLeft;
  };
  let drag = null;
  bar.addEventListener('input', () => { scroller.scrollLeft = bar.valueAsNumber; });
  bar.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    bar.focus({ preventScroll: true });
    // Keep the grab point fixed even when dragging from the end of a wide thumb.
    const thumb = parseFloat(bar.style.getPropertyValue('--thumb'));
    const scale = distance() / (bar.clientWidth - thumb);
    const x = event.clientX - bar.getBoundingClientRect().left;
    const left = scroller.scrollLeft / scale;
    if (x < left || x > left + thumb) scroller.scrollLeft = (x - thumb / 2) * scale;
    drag = { start: event.clientX, offset: scroller.scrollLeft, scale };
    bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener('pointermove', event => {
    if (drag && bar.hasPointerCapture(event.pointerId)) scroller.scrollLeft = drag.offset + (event.clientX - drag.start) * drag.scale;
  });
  bar.addEventListener('lostpointercapture', () => { drag = null; onRelease?.(); });
  scroller.addEventListener('scroll', () => { bar.value = scroller.scrollLeft; }, { passive: true });

  function wheel(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    if (!horizontal && !event.shiftKey) {
      // Leave the ordinary wheel to the page whenever it can scroll vertically.
      const page = document.scrollingElement;
      if (scroller.scrollHeight > scroller.clientHeight || page.scrollHeight > page.clientHeight) return;
    } else if (!event.cancelable) return;
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? scroller.clientWidth : 1;
    const before = scroller.scrollLeft;
    scroller.scrollLeft += (horizontal ? event.deltaX : event.deltaY) * unit;
    if (before !== scroller.scrollLeft && event.cancelable) event.preventDefault();
  }
  for (const element of [bar, scroller]) element.addEventListener('wheel', wheel, { passive: false });

  let pan;
  scroller.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch' || !distance()) return;
    if (!event.target.closest('td, th') || event.target.closest('[draggable=true]')) return;
    pan = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  scroller.addEventListener('pointermove', event => {
    if (event.pointerId !== pan?.id) return;
    const delta = pan.x - event.clientX;
    if (!scroller.hasPointerCapture(event.pointerId)) {
      if (Math.abs(delta) < 5) return;
      if (Math.abs(event.clientY - pan.y) > Math.abs(delta)) { pan = null; return; }
      // Only capture deliberate drags so a click still activates the cell.
      scroller.setPointerCapture(event.pointerId);
      scroller.classList.add('table-dragging');
    }
    scroller.scrollLeft += delta;
    pan.x = event.clientX;
  });
  const finish = event => {
    if (event.pointerId !== pan?.id) return;
    scroller.classList.remove('table-dragging');
    pan = null;
  };
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) scroller.addEventListener(type, finish);

  const resize = new ResizeObserver(() => {
    if (!scroller.isConnected) return;
    sync();
    onResize?.();
  });
  resize.observe(scroller);
  sync();
  return { sync, get dragging() { return Boolean(drag); } };
}
