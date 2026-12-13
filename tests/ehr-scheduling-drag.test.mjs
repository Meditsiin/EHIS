import test from 'node:test';
import assert from 'node:assert/strict';
import { installSchedulingDragDrop } from '../ehr/scheduling-drag.js';

function fixture(onDrop, onError) {
  const listeners = new Map(), transfer = new Map();
  const root = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type) { listeners.delete(type); },
    contains(element) { for (let node = element; node; node = node.parent) if (node === root) return true; return false; },
  };
  function node(dataset = {}, parent = root) {
    const classes = new Set();
    const element = {
      dataset, parent, draggable: Boolean(dataset.schedulingDrag), isConnected: true,
      classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) },
      contains(other) { for (let node = other; node; node = node.parent) if (node === element) return true; return false; },
      closest(selector) {
        for (let node = element; node !== root; node = node.parent) {
          if (!node) return null;
          if (selector === '[data-scheduling-drag]' && node.dataset.schedulingDrag) return node;
          if (selector === '[data-scheduling-drop]' && node.dataset.schedulingDrop) return node;
          if (selector.startsWith('[disabled]') && (node.disabled || node.inert || node.busy)) return node;
        }
        return null;
      },
    };
    return element;
  }
  const uninstall = installSchedulingDragDrop(root, { onDrop, onError });
  async function emit(type, target, relatedTarget) {
    const event = { target, relatedTarget, dataTransfer: { setData: (key, value) => transfer.set(key, value) }, prevented: false, preventDefault() { this.prevented = true; } };
    await listeners.get(type)?.(event);
    return event;
  }
  return { root, node, emit, transfer, uninstall };
}

test('only a locally started appointment drag accepts a slot and clears feedback before the move', async () => {
  let moved;
  const ui = fixture(value => {
    assert.equal(source.classList.contains('scheduling-dragging'), false);
    assert.equal(target.classList.contains('scheduling-drop-active'), false);
    moved = value;
  });
  const source = ui.node({ schedulingDrag: 'apt:["safe"]' }), target = ui.node({ schedulingDrop: 'template|2027-01-11T08:00:00Z' }), child = ui.node({}, target);
  assert.equal((await ui.emit('dragover', target)).prevented, false, 'Foreign drags are ignored');
  await ui.emit('dragstart', source);
  assert.equal(ui.transfer.get('text/plain'), 'apt:["safe"]', 'Identifiers are carried unchanged without CSS selectors');
  assert.equal(source.classList.contains('scheduling-dragging'), true);
  assert.equal((await ui.emit('dragover', child)).prevented, true);
  assert.equal(target.classList.contains('scheduling-drop-active'), true);
  await ui.emit('dragleave', target, child);
  assert.equal(target.classList.contains('scheduling-drop-active'), true, 'Crossing a child keeps the slot highlighted');
  await ui.emit('dragleave', target, source);
  assert.equal(target.classList.contains('scheduling-drop-active'), false);
  await ui.emit('dragover', target);
  assert.equal((await ui.emit('drop', target)).prevented, true);
  assert.deepEqual(moved, { id: 'apt:["safe"]', value: 'template|2027-01-11T08:00:00Z' });
  assert.equal((await ui.emit('drop', target)).prevented, false, 'A drop cannot replay the previous move');
  ui.uninstall();
});

test('cancellation, disabled timetables, replaced sources and rejected moves leave no drag state behind', async () => {
  const failure = new Error('Booking conflict'), errors = [];
  let calls = 0;
  const ui = fixture(() => { calls++; throw failure; }, error => errors.push(error));
  const source = ui.node({ schedulingDrag: 'appointment' }), target = ui.node({ schedulingDrop: 'slot' });
  source.inert = true;
  assert.equal((await ui.emit('dragstart', source)).prevented, true);
  assert.equal((await ui.emit('dragover', target)).prevented, false);
  source.inert = false;
  await ui.emit('dragstart', source);
  target.disabled = true;
  assert.equal((await ui.emit('dragover', target)).prevented, false);
  assert.equal((await ui.emit('drop', target)).prevented, false);
  assert.equal(source.classList.contains('scheduling-dragging'), false);
  assert.equal(calls, 0);
  target.disabled = false;
  await ui.emit('dragstart', source); await ui.emit('dragover', target); await ui.emit('dragend', source);
  assert.equal(target.classList.contains('scheduling-drop-active'), false);
  assert.equal(source.classList.contains('scheduling-dragging'), false);
  await ui.emit('dragstart', source); source.isConnected = false;
  assert.equal((await ui.emit('drop', target)).prevented, false, 'A rerendered appointment cannot be moved using stale state');
  source.isConnected = true;
  await ui.emit('dragstart', source); await ui.emit('dragover', target); await ui.emit('drop', target);
  assert.equal(calls, 1);
  assert.deepEqual(errors, [failure]);
  assert.equal(source.classList.contains('scheduling-dragging'), false);
  assert.equal(target.classList.contains('scheduling-drop-active'), false);
  ui.uninstall();
});
