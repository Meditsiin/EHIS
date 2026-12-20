// Delegate to the document so controls in redrawn charts, dialogs and pickers work alike.
function iconButton(element) {
  const button = element.closest?.('button[aria-label]');
  if (!button) return null;
  if (button.matches('.icon-button, .user-menu, [data-rich-command]')) return button;
  const caption = button.querySelector('.sidebar-text');
  if (caption && !caption.getClientRects().length) return button;
  const text = button.textContent.trim();
  return (!text && button.querySelector('svg')) || /^[‹›×↑↓⋯⧉]$/.test(text) ? button : null;
}

export function installButtonTooltips() {
  const tip = document.createElement('div');
  tip.id = 'button-tooltip';
  tip.setAttribute('role', 'tooltip');
  let owner, title, showTimer;
  const observer = new MutationObserver(() => {
    if (!owner.isConnected || owner.closest('[hidden], [inert], dialog:not([open]), [data-staff-screen]') ||
        !owner.getClientRects().length) hide();
  });

  function hide() {
    clearTimeout(showTimer);
    if (!owner) return;
    observer.disconnect();
    if (title && !owner.title) owner.title = title;
    if (owner.getAttribute('aria-describedby') === tip.id) owner.removeAttribute('aria-describedby');
    tip.remove();
    owner = null;
  }

  function show(button) {
    if (!button.isConnected || !button.getClientRects().length || button.closest('[inert], [data-staff-screen]')) return;
    owner = button;
    title = button.title;
    // Keep the accessible name on the button. Only announce extra detail as a description.
    tip.textContent = title || button.ariaLabel;
    if (title) button.title = '';
    if (tip.textContent !== button.ariaLabel && !button.hasAttribute('aria-describedby')) {
      button.setAttribute('aria-describedby', tip.id);
    }
    // Stay in the active top layer without opening a second menu or moving focus.
    (button.closest('dialog[open], :popover-open') || document.body).append(tip);
    const box = button.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const left = box.left + (box.width - tip.offsetWidth) / 2;
    const above = box.bottom + 6 + tip.offsetHeight > innerHeight - 8;
    tip.classList.toggle('above', above);
    const top = above ? box.top - tip.offsetHeight - 6 : box.bottom + 6;
    tip.style.left = Math.max(8, Math.min(left, width - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden', 'inert', 'open', 'data-staff-screen'] });
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    if (event.target === tip || owner?.contains(event.target)) return;
    const button = iconButton(event.target);
    if (!button || button.contains(event.relatedTarget)) return;
    hide();
    showTimer = setTimeout(() => show(button), 350);
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch') return;
    if (event.target.closest('button')?.contains(event.relatedTarget)) return;
    clearTimeout(showTimer);
    if (!owner || owner.matches(':focus-visible') || event.relatedTarget === tip || owner.contains(event.relatedTarget)) return;
    if (owner.contains(event.target) || event.target === tip) hide();
  });
  document.addEventListener('focusin', event => {
    hide();
    const button = iconButton(event.target);
    if (button?.matches(':focus-visible')) show(button);
  });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !owner) return;
    // A hovered hint dismisses first. Automatic focus on a dialog's close button
    // must not steal the Escape intended for the dialog and its draft guard.
    if (!owner.matches('dialog[open] .close-button:focus-visible') || owner.matches(':hover') || tip.matches(':hover')) {
      event.preventDefault();
      event.stopPropagation();
    }
    hide();
  }, true);
  for (const type of ['pointerdown', 'click', 'focusout', 'scroll', 'visibilitychange']) {
    document.addEventListener(type, hide, true);
  }
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
}
