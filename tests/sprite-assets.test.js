import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model, ROOT_UID } from '../js/model/model.js';
import { History } from '../js/commands/history.js';
import { createClip, createShapeBody } from '../js/commands/create.js';
import { spriteUsers } from '../js/model/queries.js';
import { assignSprite, deleteSpriteAssets, importSpriteAssets, isImageFile } from '../js/commands/sprite-assets.js';

function setup() {
  const model = new Model();
  const history = new History(model);
  const shape = () =>
    history.execute(createShapeBody({ position: { x: 0, y: 0 }, angle: 0, shape: { type: 'box', width: 1, height: 1 } }));
  const importFiles = (...names) => history.execute(importSpriteAssets(names));
  const assets = () => model.children(ROOT_UID, 'sprites').map((uid) => model.get(uid).props);
  const spriteTrack = (target, values) => {
    const clip = history.execute(createClip());
    const keys = values.map((v, index) => ({ type: 'key', props: { t: index / 10, v, interp: 'step' } }));
    const track = history.execute({
      label: 'Add track',
      run: (tx) =>
        tx.add(clip, 'tracks', undefined, {
          type: 'track',
          props: { target: model.prop(target, 'id'), channel: 'sprite' },
          children: { keys },
        }),
    });
    return { clip, track };
  };
  return { model, history, shape, importFiles, assets, spriteTrack };
}

const PLACED = { asset: 's_1', offset: [0.5, -0.25], angle: 0.3, scale: [2, -1], z: 4, visible: false };

test('spriteUsers lists shapes and tracks that use the asset, in document order', () => {
  const { model, history, shape, importFiles, spriteTrack } = setup();
  const [a, b, c] = [shape(), shape(), shape()];
  const [head, arm, foot] = importFiles('head.png', 'arm.png', 'foot.png');
  assert.deepEqual(spriteUsers(model, head), { shapes: [], tracks: [] });
  history.execute(assignSprite([c, a], head));
  history.execute(assignSprite([b], arm));
  assert.deepEqual(spriteUsers(model, head), { shapes: [a, c], tracks: [] });
  const first = spriteTrack(b, ['s_1', null, 's_1', 's_3']);
  const second = spriteTrack(a, [null, 's_1']);
  assert.deepEqual(spriteUsers(model, head), { shapes: [a, c], tracks: [first.track, second.track] });
  assert.deepEqual(spriteUsers(model, foot), { shapes: [], tracks: [first.track] });
  assert.deepEqual(spriteUsers(model, arm), { shapes: [b], tracks: [] });
  assert.throws(() => spriteUsers(model, 9999), /Unknown node uid 9999/);
});

test('isImageFile accepts by MIME type, and by extension only when the type is empty', () => {
  for (const type of ['image/png', 'image/webp', 'image/jpeg', 'IMAGE/PNG']) assert.equal(isImageFile({ name: 'x', type }), true, type);
  for (const name of ['a.png', 'a.WEBP', 'a.jpg', 'a.b.Jpeg']) assert.equal(isImageFile({ name, type: '' }), true, name);
  for (const name of ['a.gif', 'png', 'a.png.txt', 'a.']) assert.equal(isImageFile({ name, type: '' }), false, name);
  assert.equal(isImageFile({ name: 'a.png', type: 'image/gif' }), false);
  assert.equal(isImageFile({ name: 'a.png', type: 'text/plain' }), false);
});

test('importSpriteAssets appends one asset per file, in order, as one undo step', () => {
  const { model, history, importFiles, assets } = setup();
  const uids = importFiles('head.png', 'my.arm.webp', 'noextension');
  assert.deepEqual(uids, [...model.children(ROOT_UID, 'sprites')]);
  assert.deepEqual(assets(), [
    { id: 's_1', name: 'head', src: 'sprites/head.png' },
    { id: 's_2', name: 'my.arm', src: 'sprites/my.arm.webp' },
    { id: 's_3', name: 'noextension', src: 'sprites/noextension' },
  ]);
  assert.equal(history.state.undoLabel, 'Import images');
  const before = assets();
  history.undo();
  assert.deepEqual(assets(), []);
  assert.equal(history.canUndo, false);
  history.redo();
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], uids);
  assert.deepEqual(assets(), before);
});

test('importSpriteAssets numbers repeated names and sources within a batch and against existing assets', () => {
  const { importFiles, assets } = setup();
  importFiles('head.png', 'head.png');
  importFiles('head.png', 'HEAD.PNG', 'head.webp');
  assert.deepEqual(assets().map(({ name, src }) => [name, src]), [
    ['head', 'sprites/head.png'],
    ['head_2', 'sprites/head_2.png'],
    ['head_3', 'sprites/head_3.png'],
    ['HEAD', 'sprites/HEAD_4.PNG'],
    ['head_4', 'sprites/head.webp'],
  ]);
});

test('importSpriteAssets replaces the characters not allowed in src and keeps the name as given', () => {
  const { importFiles, assets } = setup();
  importFiles('a<b>c:d"e/f\\g|h?i*j#k%l\u0001m\u007fn.png', 'ñandú 1.png');
  assert.deepEqual(assets().map(({ name, src }) => [name, src]), [
    ['a<b>c:d"e/f\\g|h?i*j#k%l\u0001m\u007fn', 'sprites/a_b_c_d_e_f_g_h_i_j_k_l_m_n.png'],
    ['ñandú 1', 'sprites/ñandú 1.png'],
  ]);
});

test('importSpriteAssets names a file without a base name after its id', () => {
  const { importFiles, assets } = setup();
  importFiles('a.png', '.png', '.png');
  assert.deepEqual(assets().slice(1), [
    { id: 's_2', name: 'sprite_2', src: 'sprites/.png' },
    { id: 's_3', name: 'sprite_3', src: 'sprites/_2.png' },
  ]);
});

test('importSpriteAssets refuses bad input before allocating an id', () => {
  const { model, history } = setup();
  assert.throws(() => history.execute(importSpriteAssets([])), /at least one file name/);
  assert.throws(() => history.execute(importSpriteAssets(['a.png', 3])), /must be strings/);
  assert.equal(history.canUndo, false);
  assert.equal(model.nextId('s'), 's_1');
});

test('deleteSpriteAssets removes unused assets in one step and undo brings them back with the same uid and place', () => {
  const { model, history, importFiles, assets } = setup();
  const [a, b, c] = importFiles('a.png', 'b.png', 'c.png');
  const before = assets();
  history.execute(deleteSpriteAssets([c, a, c]));
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], [b]);
  assert.equal(history.state.undoLabel, 'Delete image');
  history.undo();
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], [a, b, c]);
  assert.deepEqual(assets(), before);
  history.redo();
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], [b]);
});

test('deleteSpriteAssets refuses every asset when one is used by a shape or by a clip key', () => {
  const { model, history, shape, importFiles, spriteTrack } = setup();
  const target = shape();
  const [free, worn, keyed] = importFiles('free.png', 'worn.png', 'keyed.png');
  history.execute(assignSprite([target], worn));
  spriteTrack(target, ['s_3']);
  const label = history.state.undoLabel;
  assert.throws(() => history.execute(deleteSpriteAssets([free, worn])), /s_2 is in use/);
  assert.throws(() => history.execute(deleteSpriteAssets([free, keyed])), /s_3 is in use/);
  assert.throws(() => history.execute(deleteSpriteAssets([free, target])), /not a sprite asset/);
  assert.throws(() => history.execute(deleteSpriteAssets([])), /at least one/);
  assert.deepEqual([...model.children(ROOT_UID, 'sprites')], [free, worn, keyed]);
  assert.equal(history.state.undoLabel, label);
});

test('assignSprite creates a sprite with defaults, in one step for several shapes', () => {
  const { model, history, shape, importFiles } = setup();
  const [a, b] = [shape(), shape()];
  const [head] = importFiles('head.png');
  assert.equal(model.prop(a, 'sprite'), null);
  history.execute(assignSprite([a, b], head));
  const expected = { asset: 's_1', offset: [0, 0], angle: 0, scale: [1, 1], z: 0, visible: true };
  assert.deepEqual(model.prop(a, 'sprite'), expected);
  assert.deepEqual(model.prop(b, 'sprite'), expected);
  assert.equal(history.state.undoLabel, 'Assign sprite');
  history.undo();
  assert.deepEqual([model.prop(a, 'sprite'), model.prop(b, 'sprite')], [null, null]);
});

test('assignSprite keeps the placement on a swap and on a clear', () => {
  const { model, history, shape, importFiles } = setup();
  const [a, bare] = [shape(), shape()];
  const [, arm] = importFiles('head.png', 'arm.png');
  history.execute({ label: 'Place', run: (tx) => tx.set(a, 'sprite', PLACED) });
  history.execute(assignSprite([a], arm));
  assert.deepEqual(model.prop(a, 'sprite'), { ...PLACED, asset: 's_2' });
  history.execute(assignSprite([a, bare], null));
  assert.deepEqual(model.prop(a, 'sprite'), { ...PLACED, asset: null });
  assert.equal(model.prop(bare, 'sprite'), null);
  assert.equal(history.state.undoLabel, 'Clear sprite');
  history.undo();
  assert.deepEqual(model.prop(a, 'sprite'), { ...PLACED, asset: 's_2' });
});

test('assignSprite refuses uids that are not shapes and assets that are not sprite assets', () => {
  const { model, history, shape, importFiles } = setup();
  const a = shape();
  const body = model.get(a).parent;
  const [head] = importFiles('head.png');
  assert.throws(() => history.execute(assignSprite([a, body], head)), /not a shape/);
  assert.throws(() => history.execute(assignSprite([a], body)), /not a sprite asset/);
  assert.throws(() => history.execute(assignSprite([a], 9999)), /not a sprite asset/);
  assert.throws(() => history.execute(assignSprite([], head)), /at least one shape/);
  assert.equal(model.prop(a, 'sprite'), null);
  assert.equal(history.state.undoLabel, 'Import images');
});
