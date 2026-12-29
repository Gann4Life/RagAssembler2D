import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachAssetDrop, startAssetDrag } from '../js/asset-drag.js';

function transferOf(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    effectAllowed: 'uninitialized',
    dropEffect: 'none',
    get types() {
      return [...data.keys()];
    },
    setData: (type, value) => data.set(type, value),
    getData: (type) => data.get(type) ?? '',
  };
}

function setup() {
  const listeners = new Map();
  const inside = {};
  const element = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
    contains: (node) => node === inside,
  };
  const log = { hovers: [], drops: [] };
  const detach = attachAssetDrop(element, {
    shapeAt: (event) => event.over ?? null,
    onHover: (uid) => log.hovers.push(uid),
    onDrop: (asset, shape) => log.drops.push([asset, shape]),
  });
  const fire = (type, dataTransfer, fields = {}) => {
    const event = {
      dataTransfer,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation: () => assert.fail('stopped'),
      ...fields,
    };
    listeners.get(type)?.(event);
    return event;
  };
  return { listeners, inside, log, detach, fire };
}

function assetDrag(uid) {
  const dataTransfer = transferOf();
  startAssetDrag({ dataTransfer }, uid);
  return dataTransfer;
}

test('startAssetDrag carries the uid under a private lower-case type and allows only a copy', () => {
  const transfer = assetDrag(7);
  assert.equal(transfer.effectAllowed, 'copy');
  assert.equal(transfer.types.length, 1);
  const [type] = transfer.types;
  assert.equal(type, type.toLowerCase());
  assert.notEqual(type, 'text/plain');
  assert.equal(transfer.getData(type), '7');
});

test('attachAssetDrop accepts over a shape, refuses elsewhere and reports hover changes once', () => {
  const { fire, log } = setup();
  const transfer = assetDrag(7);
  const empty = fire('dragenter', transfer);
  assert.deepEqual([empty.defaultPrevented, transfer.dropEffect, log.hovers], [true, 'none', []]);
  fire('dragover', transfer, { over: 3 });
  fire('dragover', transfer, { over: 3 });
  assert.equal(transfer.dropEffect, 'copy');
  fire('dragover', transfer, { over: 4 });
  fire('dragover', transfer);
  assert.equal(transfer.dropEffect, 'none');
  assert.deepEqual(log.hovers, [3, 4, null]);
  assert.deepEqual(log.drops, []);
});

test('attachAssetDrop drops on a shape once, clears the hover and ignores a drop elsewhere', () => {
  const { fire, log } = setup();
  const transfer = assetDrag(7);
  fire('dragover', transfer, { over: 3 });
  assert.equal(fire('drop', transfer, { over: 3 }).defaultPrevented, true);
  assert.deepEqual(log, { hovers: [3, null], drops: [[7, 3]] });
  assert.equal(fire('drop', transfer).defaultPrevented, true);
  assert.deepEqual(log.drops, [[7, 3]]);
});

test('attachAssetDrop clears the hover when the drag leaves the element, not when it enters a child', () => {
  const { fire, log, inside } = setup();
  const transfer = assetDrag(7);
  fire('dragover', transfer, { over: 3 });
  fire('dragleave', transfer, { relatedTarget: inside });
  assert.deepEqual(log.hovers, [3]);
  fire('dragleave', transfer, { relatedTarget: null });
  assert.deepEqual(log.hovers, [3, null]);
});

test('attachAssetDrop ignores files, text and asset drags of another session', () => {
  const { fire, log } = setup();
  const [type] = assetDrag(7).types;
  for (const transfer of [transferOf({ Files: '' }), transferOf({ 'text/plain': '7' }), transferOf({ [`${type}x`]: '7' }), undefined]) {
    for (const name of ['dragenter', 'dragover', 'dragleave', 'drop']) {
      assert.equal(fire(name, transfer, { over: 3 }).defaultPrevented, false);
    }
    if (transfer) assert.equal(transfer.dropEffect, 'none');
  }
  assert.deepEqual(log, { hovers: [], drops: [] });
});

test('attachAssetDrop detaches every listener and clears the hover', () => {
  const { fire, log, detach, listeners } = setup();
  fire('dragover', assetDrag(7), { over: 3 });
  detach();
  assert.equal(listeners.size, 0);
  assert.deepEqual(log.hovers, [3, null]);
});
