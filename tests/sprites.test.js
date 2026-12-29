import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model, ROOT_UID } from '../js/model/model.js';
import { History } from '../js/commands/history.js';
import { loadJson, newDocument } from '../js/model/io.js';
import { createShapeBody } from '../js/commands/create.js';
import { assignSprite, deleteSpriteAssets, importSpriteAssets } from '../js/commands/sprite-assets.js';
import { SpriteImages } from '../js/model/sprite-images.js';
import { assetRows, assetUsage, spriteDisplays } from '../js/model/sprites.js';
import { ragFile } from './helpers/rag-file.js';
import { addSpriteClip, fakeImage, setAll } from './helpers/sprites.js';

const near = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-9, `${label} ${actual} !== ${expected}`);

function setup() {
  const model = new Model();
  const history = new History(model);
  const images = new SpriteImages(model);
  const box = (position = { x: 0, y: 0 }) =>
    history.execute(createShapeBody({ position, angle: 0, shape: { type: 'box', width: 1, height: 1 } }));
  const importAsset = (name, image = fakeImage(name)) => {
    const [uid] = history.execute(importSpriteAssets([`${name}.png`]));
    if (image !== null) images.set(uid, image);
    return { uid, image };
  };
  const set = (uid, values) => history.execute(setAll(uid, values));
  return { model, history, images, box, importAsset, set };
}

test('SpriteImages keeps an image across undo and redo of its import and delete', () => {
  const { history, images, importAsset } = setup();
  const { uid, image } = importAsset('head');
  history.undo();
  assert.equal(images.get(uid), image);
  history.redo();
  history.execute(deleteSpriteAssets([uid]));
  assert.equal(images.has(uid), true);
  history.undo();
  assert.equal(images.get(uid), image);
  assert.equal(image.releases, 0);
});

test('SpriteImages releases every image once on New and on Load, after the event', () => {
  const saved = JSON.stringify(ragFile());
  for (const replace of [newDocument, (model) => assert.equal(loadJson(model, saved).ok, true)]) {
    const { model, images, importAsset } = setup();
    const a = importAsset('a');
    const b = importAsset('b');
    const events = [];
    images.on('images', ({ released }) => {
      events.push({ released: [...released], releases: released.map((image) => image.releases), left: images.has(a.uid) });
    });
    replace(model);
    assert.deepEqual(events, [{ released: [a.image, b.image], releases: [0, 0], left: false }]);
    assert.deepEqual([a.image.releases, b.image.releases], [1, 1]);
    assert.equal(images.get(a.uid), null);
    replace(model);
    assert.deepEqual([a.image.releases, b.image.releases], [1, 1]);
  }
});

test('SpriteImages.set over an image announces and releases the old one; the same image is kept', () => {
  const { images, importAsset } = setup();
  const { uid, image } = importAsset('head');
  const events = [];
  const off = images.on('images', ({ released }) => events.push([released.length, image.releases, images.get(uid).name]));
  images.set(uid, image);
  assert.deepEqual([events, image.releases], [[], 0]);
  const next = fakeImage('next');
  images.set(uid, next);
  assert.deepEqual(events, [[1, 0, 'next']]);
  assert.deepEqual([image.releases, next.releases], [1, 0]);
  images.set(uid + 1, fakeImage('other'));
  assert.deepEqual(events[1], [0, 1, 'next']);
  off();
  images.set(uid + 2, fakeImage('late'));
  assert.equal(events.length, 2);
});

test('SpriteImages releases the images even when a listener throws', () => {
  const { model, images, importAsset } = setup();
  const { image } = importAsset('head');
  images.on('images', () => {
    throw new Error('listener');
  });
  assert.throws(() => newDocument(model), /listener/);
  assert.equal(image.releases, 1);
});

test('spriteDisplays places a sprite by body, shape frame, offset and angle', () => {
  const { model, history, images, box, importAsset, set } = setup();
  const shape = box({ x: 1, y: 2 });
  const { uid, image } = importAsset('head');
  history.execute(assignSprite([shape], uid));
  set(model.get(shape).parent, { angle: Math.PI / 2 });
  set(shape, { 'shape.center': [0.5, 0], 'sprite.offset': [0, 0.25] });
  const [display, ...rest] = spriteDisplays(model, images);
  assert.deepEqual(rest, []);
  assert.equal(display.shape, shape);
  assert.equal(display.image, image);
  assert.equal(display.placeholder, null);
  near(display.x, 0.75, 'x');
  near(display.y, 2.5, 'y');
  near(display.angle, Math.PI / 2, 'angle');
  assert.deepEqual(display.scale, [1, 1]);
  const pixelsPerMeter = model.prop(ROOT_UID, 'units.pixelsPerMeter');
  assert.deepEqual([(display.image.width * display.scale[0]) / pixelsPerMeter, (display.image.height * display.scale[1]) / pixelsPerMeter], [2, 1]);
  set(shape, { 'shape.angle': 0.2, 'sprite.angle': 0.3, 'sprite.scale': [-2, 3] });
  const [turned] = spriteDisplays(model, images);
  near(turned.angle, Math.PI / 2 + 0.5, 'turned');
  near(turned.x, 1 - 0.25 * Math.cos(0.2), 'turned x');
  near(turned.y, 2.5 - 0.25 * Math.sin(0.2), 'turned y');
  assert.deepEqual(turned.scale, [-2, 3]);
});

test('spriteDisplays applies the root transform and the pose, and rests bodies missing from the pose', () => {
  const { model, history, images, box, importAsset, set } = setup();
  const [a, b] = [box({ x: 1, y: 0 }), box({ x: 5, y: 0 })];
  const { uid } = importAsset('head');
  history.execute(assignSprite([a, b], uid));
  set(ROOT_UID, { position: [10, 0], angle: Math.PI / 2 });
  const pose = new Map([[model.get(a).parent, { x: 2, y: 1, angle: 0.5 }]]);
  const [posed, resting] = spriteDisplays(model, images, pose);
  near(posed.x, 9);
  near(posed.y, 2);
  near(posed.angle, Math.PI / 2 + 0.5);
  near(resting.x, 10);
  near(resting.y, 5);
});

test('spriteDisplays orders by z, then document order', () => {
  const { model, history, images, box, importAsset, set } = setup();
  const shapes = [box(), box(), box(), box()];
  const { uid } = importAsset('head');
  history.execute(assignSprite(shapes, uid));
  const [a, b, c, d] = shapes;
  set(a, { 'sprite.z': 3 });
  set(c, { 'sprite.z': -1 });
  set(d, { 'sprite.z': 3 });
  assert.deepEqual(spriteDisplays(model, images).map((item) => item.shape), [c, b, a, d]);
});

test('spriteDisplays skips hidden, unassigned, invalid and non-finite sprites', () => {
  const { model, history, images, box, importAsset, set } = setup();
  const shape = box();
  box();
  const { uid } = importAsset('head');
  history.execute(assignSprite([shape], uid));
  const shown = () => spriteDisplays(model, images).length;
  assert.equal(shown(), 1);
  const cases = [
    { 'sprite.visible': false },
    { 'sprite.asset': null },
    { 'shape.width': 0 },
    { 'sprite.offset': [Number.NaN, 0] },
    { 'sprite.angle': Infinity },
    { 'sprite.scale': [1] },
    { 'sprite.z': null },
  ];
  for (const values of cases) {
    set(shape, values);
    assert.equal(shown(), 0, JSON.stringify(Object.keys(values)));
    history.undo();
    assert.equal(shown(), 1);
  }
  assert.equal(spriteDisplays(model, images, new Map([[model.get(shape).parent, { x: Number.NaN, y: 0, angle: 0 }]])).length, 0);
});

test('spriteDisplays gives a placeholder of the local extent for a missing image or an unknown asset', () => {
  const { model, history, images, box, importAsset, set } = setup();
  const shape = box();
  const { uid } = importAsset('head', null);
  history.execute(assignSprite([shape], uid));
  const extent = (record) => {
    set(shape, { shape: record });
    const [display] = spriteDisplays(model, images);
    assert.equal(display.image, null);
    return display.placeholder;
  };
  assert.deepEqual(extent({ type: 'box', center: [3, 1], width: 2, height: 0.5, angle: 0.7 }), { width: 2, height: 0.5 });
  assert.deepEqual(extent({ type: 'circle', center: [0.5, 0], radius: 0.25 }), { width: 0.5, height: 0.5 });
  const triangle = extent({ type: 'polygon', vertices: [[1, 1], [4, 1], [1, 7]] });
  near(triangle.width, 3);
  near(triangle.height, 6);
  set(shape, { 'sprite.asset': 's_404' });
  assert.equal(spriteDisplays(model, images)[0].image, null);
  assert.notEqual(spriteDisplays(model, images)[0].placeholder, null);
  set(shape, { 'sprite.asset': model.prop(shape, 'id') });
  assert.equal(spriteDisplays(model, images)[0].image, null);
});

test('assetRows lists the assets in order with the id as a muted label and the thumbnail URL', () => {
  const { model, images, importAsset, set } = setup();
  const a = importAsset('head');
  const b = importAsset('arm', null);
  set(b.uid, { name: '' });
  assert.deepEqual(assetRows(model, images), [
    { uid: a.uid, label: 'head', muted: false, src: 'sprites/head.png', url: 'blob:head' },
    { uid: b.uid, label: 's_2', muted: true, src: 'sprites/arm.png', url: null },
  ]);
});

test('assetUsage lists shapes, then clip tracks, each once for several assets', () => {
  const { model, history, box, importAsset, set } = setup();
  const [a, b] = [box(), box()];
  const head = importAsset('head').uid;
  const arm = importAsset('arm').uid;
  history.execute(assignSprite([b], head));
  history.execute(assignSprite([a], arm));
  set(a, { name: '' });
  history.execute(addSpriteClip(model.prop(b, 'id'), ['s_1', 's_2']));
  history.execute(addSpriteClip('f_404', ['s_1'], { name: '', key: 'run' }));
  const [shapeA, shapeB] = [
    { uid: a, label: 'f_1', muted: true, icon: 'box' },
    { uid: b, label: 'box_2', muted: false, icon: 'box' },
  ];
  const walk = { uid: b, label: 'Walk · box_2', muted: false, icon: 'box' };
  const lost = { uid: null, label: 'run · f_404', muted: true, icon: 'shape' };
  assert.deepEqual(assetUsage(model, [head]), [shapeB, walk, lost]);
  assert.deepEqual(assetUsage(model, [arm, head]), [shapeA, shapeB, walk, lost]);
  assert.deepEqual(assetUsage(model, []), []);
  assert.throws(() => assetUsage(model, [9999]), /Unknown node uid/);
});
