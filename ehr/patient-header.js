// Keep two visual rows: trailing identity controls share the existing clinical row.
export function fitPatientHeader(header) {
  if (!header) return () => {};
  // Keep the displayed identity available even when a long name is clipped or the code wraps to the second row.
  const name = header.querySelector('.patient-name'), meta = header.querySelector('.header-patient-meta');
  if (name && meta) {
    name.title = name.textContent + ' · ' + name.title;
    meta.id = 'selected-patient-identity';
    name.setAttribute('aria-describedby', meta.id);
  }
  const first = header.querySelector('.header-patient-line');
  const second = header.querySelector('.header-patient-context');
  const spill = header.querySelector('.header-patient-spill');
  const alerts = [...second.querySelectorAll('.pc-alert-directives, .pc-alert-allergy, .pc-alert-isolation, .io-badge')];
  const items = parent => [...parent.children].flatMap(element => element.matches('[popover]') ? []
    : getComputedStyle(element).display === 'contents' ? items(element) : [element]);
  const slots = items(first).filter(element => !element.matches('.patient-name,.favourite-toggle')).map(element => {
    const anchor = document.createComment('header item');
    element.before(anchor);
    return { element, anchor };
  });
  const move = (element, parent, before = null) => {
    if (element.parentNode === parent && element.nextSibling === before) return;
    if (parent.moveBefore) parent.moveBefore(element, before);
    else parent.insertBefore(element, before);
  };
  let disposed = false, frame = 0;
  const fit = () => {
    if (disposed || !header.isConnected) return;
    const focused = header.contains(document.activeElement) ? document.activeElement : null;
    const scroll = second.scrollLeft;
    second.classList.remove('alerts-first');
    const parents = slots.map(({ element }) => element.parentNode);
    for (const { element, anchor } of slots) if (anchor.nextSibling !== element) move(element, anchor.parentNode, anchor.nextSibling);
    for (let index = slots.length - 1; index >= 0 && first.scrollWidth > first.clientWidth + 1; index--) {
      move(slots[index].element, spill, spill.firstChild);
    }
    slots.forEach(({ element }, index) => {
      if (parents[index] === element.parentNode || !element.hasAttribute('popovertarget')) return;
      const popover = document.getElementById(element.getAttribute('popovertarget'));
      if (popover?.matches(':popover-open')) popover.hidePopover();
    });
    // Keep alerts after the kidney indicator unless that would hide them on initial display.
    const right = second.getBoundingClientRect().right - second.scrollLeft;
    if (alerts.some(alert => alert.getBoundingClientRect().right > right)) second.classList.add('alerts-first');
    second.scrollLeft = scroll;
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  };
  fit();
  let width = first.clientWidth;
  const observer = new ResizeObserver(() => {
    if (first.clientWidth === width) return;
    width = first.clientWidth;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  });
  observer.observe(first);
  document.fonts.ready.then(fit);
  return () => { disposed = true; observer.disconnect(); cancelAnimationFrame(frame); };
}
