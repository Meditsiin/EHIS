export function installSchedulingDragDrop(root, { onDrop, onError } = {}) {
  let active, highlighted;
  const enabled = element => element && root.contains(element) && element.isConnected !== false
    && !element.disabled && !element.closest('[disabled], [inert], [aria-disabled="true"], [aria-busy="true"]');
  const highlight = target => {
    if (highlighted === target) return;
    highlighted?.classList.remove('scheduling-drop-active');
    highlighted = target;
    highlighted?.classList.add('scheduling-drop-active');
  };
  const clear = () => {
    active?.element.classList.remove('scheduling-dragging');
    active = null;
    highlight(null);
  };
  const dropTarget = event => {
    if (!active) return null;
    if (!enabled(active.element)) { clear(); return null; }
    const target = event.target.closest?.('[data-scheduling-drop]');
    return enabled(target) && target.dataset.schedulingDrop ? target : null;
  };
  const handlers = {
    dragstart(event) {
      clear();
      const source = event.target.closest?.('[data-scheduling-drag]');
      if (!source || !source.dataset.schedulingDrag) return;
      if (!enabled(source) || !source.draggable || !event.dataTransfer) { event.preventDefault(); return; }
      active = { id: source.dataset.schedulingDrag, element: source };
      event.dataTransfer.setData('application/x-ehr-appointment', active.id);
      event.dataTransfer.setData('text/plain', active.id);
      event.dataTransfer.effectAllowed = 'move';
      source.classList.add('scheduling-dragging');
    },
    dragover(event) {
      const target = dropTarget(event);
      highlight(target);
      if (!target) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    },
    dragleave(event) {
      const target = event.target.closest?.('[data-scheduling-drop]');
      if (target === highlighted && !target?.contains(event.relatedTarget)) highlight(null);
    },
    async drop(event) {
      const target = dropTarget(event), id = active?.id, value = target?.dataset.schedulingDrop;
      clear();
      if (!target) return;
      event.preventDefault();
      try { await onDrop({ id, value }); }
      catch (error) { if (onError) onError(error); else throw error; }
    },
    dragend: clear,
  };
  for (const [type, handler] of Object.entries(handlers)) root.addEventListener(type, handler);
  return () => {
    clear();
    for (const [type, handler] of Object.entries(handlers)) root.removeEventListener(type, handler);
  };
}
