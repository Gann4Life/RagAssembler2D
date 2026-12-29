import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditor } from '../js/editor.js';
import { ROOT_UID } from '../js/model/model.js';
import { SpriteImages } from '../js/model/sprite-images.js';
import { newDocument } from '../js/model/io.js';
import { createShapeBody } from '../js/commands/create.js';
import { setProps } from '../js/commands/props.js';
import { addSpriteClip, fakeImage } from './helpers/sprites.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const png = (name) => ({ name, type: 'image/png' });

function setup({ pick = () => Promise.resolve([]), read, confirm } = {}) {
  const log = { notices: [], images: new Map(), reads: [], statuses: [] };
  const editor = createEditor({
    imageFiles: {
      pick,
      read: (file) => {
        log.reads.push(file.name);
        if (read) return read(file, log);
        if (file.name.startsWith('broken')) return Promise.reject(new Error('decode'));
        const image = fakeImage(file.name);
        log.images.set(file.name, image);
        return Promise.resolve(image);
      },
    },
    notify: (notice) => {
      log.notices.push(notice);
      return Promise.resolve();
    },
    status: (text) => log.statuses.push(text),
    ...(confirm ? { confirm } : {}),
  });
  const { model, history } = editor;
  const box = () =>
    history.execute(createShapeBody({ position: { x: 0, y: 0 }, angle: 0, shape: { type: 'box', width: 1, height: 1 } }));
  const names = () => model.children(ROOT_UID, 'sprites').map((uid) => model.prop(uid, 'name'));
  return { editor, log, box, names, ...editor };
}

function heldRead() {
  const pending = [];
  const read = (file, log) =>
    new Promise((resolve) => {
      const image = fakeImage(file.name);
      log.images.set(file.name, image);
      pending.push(() => resolve(image));
    });
  return { read, release: () => pending.splice(0).forEach((resolve) => resolve()) };
}

test('imageFiles is optional, checked, and import-images is registered only with it', async () => {
  const editor = createEditor();
  assert.ok(editor.images instanceof SpriteImages);
  assert.equal(editor.actions.has('import-images'), false);
  assert.equal(editor.actions.reason('import-images'), 'not available yet');
  assert.equal(editor.actions.has('delete-image'), true);
  assert.deepEqual(await editor.importImages([png('a.png')]), []);
  assert.equal(setup().actions.has('import-images'), true);
  for (const imageFiles of [{}, { pick() {} }, { read() {} }, 'x', undefined === 0]) {
    assert.throws(() => createEditor({ imageFiles }), TypeError);
  }
});

test('importImages adds the readable files in order as one undo step, stores and selects them, and lists the rest', async () => {
  const { importImages, names, images, selection, history, log, model } = setup();
  const files = [png('head.png'), { name: 'notes.txt', type: 'text/plain' }, png('broken.png'), { name: 'arm.webp', type: '' }];
  const uids = await importImages(files);
  assert.deepEqual(names(), ['head', 'arm']);
  assert.deepEqual(uids, [...model.children(ROOT_UID, 'sprites')]);
  assert.deepEqual(selection.objects, uids);
  assert.deepEqual(uids.map((uid) => images.get(uid)), [log.images.get('head.png'), log.images.get('arm.webp')]);
  assert.deepEqual(log.reads, ['head.png', 'broken.png', 'arm.webp']);
  assert.deepEqual(log.notices, [
    {
      kind: 'import-error',
      title: 'Some images were not imported',
      message: '2 files skipped.',
      items: ['notes.txt: not a PNG, WebP or JPEG image', 'broken.png: the image could not be read'],
      closeLabel: 'OK',
    },
  ]);
  assert.equal(history.state.undoLabel, 'Import images');
  history.undo();
  assert.deepEqual(names(), []);
  assert.equal(history.canUndo, false);
  history.redo();
  assert.equal(images.get(uids[0]), log.images.get('head.png'));
  assert.deepEqual([...log.images.values()].map((image) => image.releases), [0, 0]);
});

test('importImages keeps the given order whatever file is read first', async () => {
  const delays = { 'slow.png': 5, 'fast.png': 0 };
  const { importImages, names, images } = setup({
    read: (file) => new Promise((resolve) => setTimeout(() => resolve(fakeImage(file.name)), delays[file.name])),
  });
  const uids = await importImages([png('slow.png'), png('fast.png')]);
  assert.deepEqual(names(), ['slow', 'fast']);
  assert.deepEqual(uids.map((uid) => images.get(uid).name), ['slow.png', 'fast.png']);
});

test('importImages with only bad files adds nothing, records no step and keeps the selection', async () => {
  const { importImages, names, selection, history, log, box } = setup();
  const shape = box();
  selection.set([shape]);
  const label = history.state.undoLabel;
  assert.deepEqual(await importImages([png('broken.png')]), []);
  assert.deepEqual(names(), []);
  assert.equal(history.state.undoLabel, label);
  assert.deepEqual(selection.objects, [shape]);
  assert.equal(log.notices[0].title, 'No image was imported');
  assert.equal(log.notices[0].message, '1 file skipped.');
  assert.deepEqual(await importImages([]), []);
  assert.equal(log.notices.length, 1);
});

test('importImages drops and releases what it read when the document was replaced meanwhile', async () => {
  const held = heldRead();
  const { importImages, names, model, history, log, actions, images } = setup({ read: held.read });
  const importing = importImages([png('a.png'), { name: 'x.gif', type: 'image/gif' }]);
  newDocument(model);
  held.release();
  assert.deepEqual(await importing, []);
  assert.deepEqual(names(), []);
  assert.equal(history.canUndo, false);
  assert.equal(log.images.get('a.png').releases, 1);
  assert.deepEqual(log.notices, []);
  assert.equal(actions.isEnabled('import-images'), true);
  const again = importImages([png('b.png')]);
  held.release();
  const [uid] = await again;
  assert.equal(images.get(uid), log.images.get('b.png'));
  assert.equal(log.images.get('b.png').releases, 0);
});

test('importImages drops and releases what it read when Simulate started, and is refused in Simulate', async () => {
  const held = heldRead();
  const { importImages, names, modes, log } = setup({ read: held.read });
  const importing = importImages([png('a.png')]);
  modes.startSimulate();
  held.release();
  assert.deepEqual(await importing, []);
  assert.deepEqual(names(), []);
  assert.equal(log.images.get('a.png').releases, 1);
  assert.deepEqual(await importImages([png('b.png')]), []);
  assert.deepEqual(log.reads, ['a.png']);
});

test('onImporting reports when reading starts and ends, with the import action already refreshed', async () => {
  const held = heldRead();
  const { editor, importImages, actions } = setup({ read: held.read });
  const seen = [];
  const off = editor.onImporting((reading) => seen.push([reading, actions.isEnabled('import-images')]));
  const importing = importImages([png('a.png')]);
  assert.deepEqual(seen, [[true, false]]);
  held.release();
  await importing;
  assert.deepEqual(seen, [[true, false], [false, true]]);
  await importImages([{ name: 'x.gif', type: 'image/gif' }]);
  assert.deepEqual(seen.slice(2), [[true, false], [false, true]]);
  off();
  await importImages([]);
  assert.equal(seen.length, 4);
});

test('importImages waits for an open gesture to end and stays out of its undo step', async () => {
  const { importImages, names, history, model } = setup();
  history.beginGesture();
  history.execute(setProps([ROOT_UID], { name: 'dragged' }, 'Drag'));
  const importing = importImages([png('a.png')]);
  await settle();
  assert.deepEqual(names(), []);
  history.endGesture();
  assert.equal((await importing).length, 1);
  assert.equal(history.state.undoLabel, 'Import images');
  history.undo();
  assert.equal(model.prop(ROOT_UID, 'name'), 'dragged');
  assert.equal(history.state.undoLabel, 'Drag');
});

test('importImages waiting for a gesture is dropped when New replaces the document', async () => {
  const { importImages, names, history, model, log } = setup();
  history.beginGesture();
  const importing = importImages([png('a.png')]);
  await settle();
  newDocument(model);
  assert.deepEqual(await importing, []);
  assert.deepEqual(names(), []);
  assert.equal(log.images.get('a.png').releases, 1);
});

test('importImages never rejects when a listener throws, and leaks no image', async () => {
  const { importImages, model, actions, log } = setup();
  model.on('change', () => {
    throw new Error('listener');
  });
  assert.deepEqual(await importImages([png('a.png')]), []);
  assert.equal(log.images.get('a.png').releases, 1);
  assert.equal(actions.isEnabled('import-images'), true);
});

test('reading disables import-images and a second import, without a reason', async () => {
  const held = heldRead();
  const { importImages, actions, names, log } = setup({ read: held.read });
  const first = importImages([png('a.png')]);
  assert.equal(actions.isEnabled('import-images'), false);
  assert.equal(actions.reason('import-images'), null);
  assert.deepEqual(await importImages([png('b.png')]), []);
  held.release();
  await first;
  assert.deepEqual(names(), ['a']);
  assert.deepEqual(log.reads, ['a.png']);
  assert.equal(actions.isEnabled('import-images'), true);
});

test('import-images picks synchronously and imports the chosen files', async () => {
  let picks = 0;
  const { actions, names, editor } = setup({
    pick: () => {
      picks += 1;
      return Promise.resolve([png('a.png'), png('b.png')]);
    },
  });
  editor.actions.run('import-images');
  assert.equal(picks, 1);
  assert.equal(actions.isEnabled('import-images'), true);
  await settle();
  assert.deepEqual(names(), ['a', 'b']);
});

test('a picker that never settles, rejects or throws leaves import-images usable', async () => {
  const picks = [
    () => new Promise(() => {}),
    () => Promise.reject(new Error('picker')),
    () => {
      throw new Error('picker');
    },
    () => Promise.resolve([png('a.png')]),
  ];
  const { actions, names, log } = setup({ pick: () => picks.shift()() });
  for (let left = 3; left >= 1; left -= 1) {
    assert.equal(actions.run('import-images'), true);
    await settle();
    assert.equal(picks.length, left);
    assert.equal(actions.isEnabled('import-images'), true);
  }
  actions.run('import-images');
  await settle();
  assert.deepEqual(names(), ['a']);
  assert.deepEqual(log.notices, []);
});

test('import-images is enabled in Edit and Animate, and gives the mode reason in Simulate only', async () => {
  const { actions, history, modes, importImages, log } = setup();
  const [clip] = [history.execute({ label: 'Clip', run: (tx) => tx.model.get(tx.add(ROOT_UID, 'clips', undefined, { type: 'clip', props: { key: 'c', name: 'c', length: 1 } })).uid })];
  assert.equal(actions.isEnabled('import-images'), true);
  history.beginGesture();
  assert.equal(actions.isEnabled('import-images'), false);
  assert.equal(actions.reason('import-images'), null);
  history.cancelGesture();
  modes.openClip(clip);
  assert.equal(actions.isEnabled('import-images'), true);
  assert.equal((await importImages([png('a.png')])).length, 1);
  modes.startSimulate();
  assert.equal(actions.run('import-images', { label: 'Import' }), false);
  assert.deepEqual(log.statuses, ['Import: only in Edit and Animate modes']);
});

test('import-images is unavailable while a confirmation is open', async () => {
  let answer;
  const { actions, box } = setup({ confirm: () => new Promise((resolve) => (answer = resolve)) });
  box();
  actions.run('new');
  assert.equal(actions.isEnabled('import-images'), false);
  assert.equal(actions.reason('import-images'), null);
  answer(false);
  await settle();
  assert.equal(actions.isEnabled('import-images'), true);
});

test('delete-image needs selected, unused assets in Edit mode and leaves other objects alone', async () => {
  const { actions, importImages, assignSprite, selection, names, history, modes, model, box } = setup();
  const shape = box();
  const [a, b, c] = await importImages([png('a.png'), png('b.png'), png('c.png')]);
  const reason = () => [actions.isEnabled('delete-image'), actions.reason('delete-image')];
  selection.set([shape]);
  assert.deepEqual(reason(), [false, 'select an image']);
  assignSprite([shape], b);
  const track = history.execute(addSpriteClip(model.prop(shape, 'id'), [model.prop(c, 'id')]));
  selection.set([a, b]);
  assert.deepEqual(reason(), [false, 'in use, see Used by']);
  selection.set([a, c]);
  assert.deepEqual(reason(), [false, 'in use, see Used by']);
  assert.equal(actions.run('delete-image'), false);
  selection.set([shape, a]);
  assert.deepEqual(reason(), [true, null]);
  history.beginGesture();
  assert.deepEqual(reason(), [false, null]);
  history.cancelGesture();
  modes.openClip(model.get(track).parent);
  assert.deepEqual(reason(), [false, 'only in Edit mode']);
  modes.openClip(null);
  assert.equal(actions.run('delete-image'), true);
  assert.deepEqual(names(), ['b', 'c']);
  assert.deepEqual(selection.objects, [shape]);
  assert.equal(model.get(shape).type, 'shape');
  assert.equal(history.state.undoLabel, 'Delete image');
  history.undo();
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], [a, b, c]);
});

test('assignSprite assigns and clears in Edit mode without changing the selection', async () => {
  const { importImages, assignSprite, selection, history, model, box } = setup();
  const shape = box();
  const [a] = await importImages([png('a.png')]);
  assert.equal(assignSprite([shape], a), true);
  assert.equal(model.prop(shape, 'sprite.asset'), 's_1');
  assert.equal(history.state.undoLabel, 'Assign sprite');
  assert.deepEqual(selection.objects, [a]);
  assert.equal(assignSprite([shape], null), true);
  assert.equal(model.prop(shape, 'sprite.asset'), null);
  assert.equal(history.state.undoLabel, 'Clear sprite');
});

test('assignSprite is refused outside Edit mode, in a gesture, during a confirmation and for wrong uids', async () => {
  let answer;
  const { importImages, assignSprite, actions, history, modes, model, box } = setup({ confirm: () => new Promise((resolve) => (answer = resolve)) });
  const shape = box();
  const [a] = await importImages([png('a.png')]);
  const body = model.get(shape).parent;
  const label = history.state.undoLabel;
  assert.equal(assignSprite([], a), false);
  assert.equal(assignSprite([shape, body], a), false);
  assert.equal(assignSprite([9999], a), false);
  assert.equal(assignSprite([shape], body), false);
  assert.equal(assignSprite([shape], 9999), false);
  modes.startSimulate();
  assert.equal(assignSprite([shape], a), false);
  modes.stopSimulate();
  history.beginGesture();
  assert.equal(assignSprite([shape], a), false);
  history.cancelGesture();
  actions.run('new');
  assert.equal(assignSprite([shape], a), false);
  answer(false);
  await settle();
  assert.equal(model.prop(shape, 'sprite'), null);
  assert.equal(history.state.undoLabel, label);
  assert.equal(assignSprite([shape], a), true);
});
