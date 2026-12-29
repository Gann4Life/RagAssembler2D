import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEditor } from '../js/editor.js';
import { ROOT_UID } from '../js/model/model.js';
import { loadJson } from '../js/model/io.js';
import { setProps } from '../js/commands/props.js';
import { MIXED, editCommand, fieldRow, sharedValue } from '../js/inspector/rows.js';
import { PAGE_BUILDERS, inspectorPage } from '../js/inspector/page.js';
import { rootPage } from '../js/inspector/root-page.js';
import { bodyPage } from '../js/inspector/body-page.js';
import { jointPage } from '../js/inspector/joint-page.js';
import { shapePage } from '../js/inspector/shape-page.js';
import { spriteAssetPage } from '../js/inspector/sprite-asset-page.js';
import { assignSprite, importSpriteAssets } from '../js/commands/sprite-assets.js';
import { rigDocument } from './helpers/rigs.js';
import { addSpriteClip, fakeImage } from './helpers/sprites.js';

const near = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-9, `${label} ${actual} !== ${expected}`);

function rigJson() {
  const json = rigDocument('puppet', 'base', [
    { id: 'base', at: [0, 0.1], shapes: [{ type: 'box', center: [0, 0], width: 0.6, height: 0.2, angle: 0 }] },
    { id: 'pole', at: [0, 0.7], angle: 0.5, shapes: [{ type: 'box', center: [0, 0], width: 0.1, height: 1, angle: 0 }, { type: 'circle', center: [0, 0.5], radius: 0.1 }], parent: 'base', anchor: [0, 0.2] },
    { id: 'tip', at: [0, 1.3], shapes: [{ type: 'circle', center: [0, 0], radius: 0.1 }], parent: 'pole', anchor: [0, 1.2] },
  ]);
  json.bodies[2].fixtures[0].name = '';
  json.bodies[1].mass = 1.2345;
  json.clips.push({
    key: 'walk',
    name: 'walk',
    loop: false,
    hold: true,
    layer: 0,
    blend: 'override',
    length: 2,
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    tracks: [
      { target: 'root', channel: 'strength', keys: [{ t: 0, v: 0.5, interp: 'linear' }, { t: 2, v: 0.25, interp: 'linear' }] },
      { target: 'root', channel: 'bodyAngle', keys: [{ t: 0, v: Math.PI / 2, interp: 'linear' }] },
    ],
    events: [],
  });
  return json;
}

function setup() {
  const editor = createEditor();
  const result = loadJson(editor.model, JSON.stringify(rigJson()));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const { model } = editor;
  const uid = (id) => model.uidOf(id);
  const page = () => inspectorPage(editor);
  const rowOf = (current, id) => current.sections.flatMap((section) => section.rows).find((row) => row.id === id);
  return { editor, model, uid, page, rowOf };
}

function ctxOf(editor, type, uids, overrides = {}) {
  return { model: editor.model, type, uids, editable: true, reason: null, animate: null, pixelsPerMeter: 32, ...overrides };
}

test('inspector: an empty selection shows only the Document page, without selecting the root', () => {
  const { editor, page, rowOf } = setup();
  const current = page();
  assert.equal(current.kind, 'object');
  assert.equal(current.type, 'document');
  assert.deepEqual(current.uids, [ROOT_UID]);
  assert.equal(current.title, 'Document');
  assert.equal(current.summary, null);
  assert.deepEqual(current.sections.map((section) => section.id), ['document']);
  assert.deepEqual(current.sections.flatMap((section) => section.rows).map((row) => row.id), ['units.pixelsPerMeter', 'preview.gravity']);
  assert.deepEqual(editor.selection.objects, []);
  editor.selection.set([ROOT_UID]);
  const root = page();
  assert.notEqual(root.structure, current.structure);
  assert.equal(root.type, 'root');
  assert.equal(root.title, 'Ragdoll · puppet');
  assert.deepEqual(root.sections.map((section) => section.id), ['ragdoll', 'drive', 'balance']);
  assert.deepEqual(root.sections.map((section) => section.label), ['Ragdoll', 'Drive', 'Balance controller']);
  assert.deepEqual(root.sections[0].rows.map((row) => row.id), ['name', 'id', 'position', 'angle', 'rootBody']);
  assert.deepEqual(root.sections[1].rows.map((row) => [row.id, row.label]), [
    ['channels.strength', 'Strength'],
    ['channels.balance', 'Balance'],
    ['channels.gain', 'Gain'],
    ['channels.damping', 'Damping'],
  ]);
  assert.equal(rowOf(root, 'units.pixelsPerMeter'), undefined);
  assert.equal(rowOf(root, 'preview.gravity'), undefined);
  assert.equal(PAGE_BUILDERS.root, rootPage);
  assert.equal(PAGE_BUILDERS.document, rootPage);
  assert.equal(PAGE_BUILDERS.body, bodyPage);
  assert.equal(PAGE_BUILDERS.joint, jointPage);
  assert.equal(PAGE_BUILDERS.shape, shapePage);
  assert.equal(PAGE_BUILDERS.spriteAsset, spriteAssetPage);
  assert.ok(Object.isFrozen(PAGE_BUILDERS));
});

test('inspector: several types give a mixed page, a type without a builder an unbuilt page', () => {
  const { editor, uid, page, model } = setup();
  editor.selection.set([uid('b_base'), uid('j_pole'), uid('b_tip')]);
  const mixed = page();
  assert.equal(mixed.kind, 'mixed');
  assert.equal(mixed.type, null);
  assert.equal(mixed.title, '3 objects selected');
  assert.equal(mixed.summary, '2 bodies, 1 joint');
  assert.deepEqual(mixed.sections, []);
  assert.deepEqual(mixed.uids, [uid('b_base'), uid('j_pole'), uid('b_tip')]);
  const [clip] = model.children(ROOT_UID, 'clips');
  editor.selection.set([clip]);
  assert.equal(page().kind, 'unbuilt');
  assert.equal(page().title, 'Clip · walk');
  const shapes = model.children(uid('b_pole'), 'fixtures');
  editor.selection.set([shapes[0]]);
  assert.equal(page().kind, 'object');
  assert.equal(page().title, 'Shape · pole_0');
  editor.selection.set([...shapes]);
  assert.equal(page().title, '2 shapes');
  assert.equal(page().type, 'shape');
  editor.selection.set([uid('b_base'), uid('b_pole')]);
  assert.equal(page().title, '2 bodies');
});

test('inspector: the timeline list is shown when focused, and the root page when it is empty', () => {
  const { editor, model, page } = setup();
  const clip = model.children(ROOT_UID, 'clips')[0];
  const track = model.children(clip, 'tracks')[0];
  const key = model.children(track, 'keys')[0];
  editor.selection.set([key]);
  assert.equal(editor.selection.focus, 'timeline');
  assert.equal(page().kind, 'unbuilt');
  assert.equal(page().title, 'Key');
  editor.selection.remove([key]);
  assert.equal(editor.selection.focus, 'timeline');
  assert.equal(page().type, 'document');
});

test('inspector: body rows show display units, the mass, the shapes and the root body button', () => {
  const { editor, uid, page, rowOf, model } = setup();
  editor.selection.set([uid('b_pole')]);
  const current = page();
  assert.equal(current.title, 'Body · pole');
  assert.deepEqual(current.sections.map((section) => section.id), ['body', 'physics', 'shapes', 'actions']);
  assert.equal(rowOf(current, 'position'), undefined);
  assert.equal(rowOf(current, 'angle'), undefined);
  const damping = rowOf(current, 'linearDamping');
  assert.equal(damping.label, 'Linear damping');
  assert.equal(damping.unit, '1/s');
  assert.equal(damping.min, 0);
  assert.equal(damping.text, '0');
  assert.equal(rowOf(current, 'fixedRotation').control, 'checkbox');
  assert.equal(rowOf(current, 'fixedRotation').value, false);
  const mass = rowOf(current, 'mass');
  assert.equal(mass.control, 'number');
  assert.equal(mass.unit, 'kg');
  assert.equal(mass.value, 1.2345);
  assert.equal(mass.text, '1.23');
  assert.deepEqual([mass.min, mass.exclusiveMin], [0, true]);
  assert.equal(mass.readOnly, false);
  assert.equal(mass.edit.kind, 'props');
  const shapes = rowOf(current, 'shapes');
  assert.equal(shapes.control, 'list');
  assert.deepEqual(shapes.items.map((item) => [item.label, item.muted, item.icon]), [['pole_0', false, 'box'], ['pole_1', false, 'circle']]);
  assert.deepEqual(shapes.items.map((item) => item.uid), [...model.children(uid('b_pole'), 'fixtures')]);
  assert.deepEqual(shapes.edit, { kind: 'select' });
  const button = rowOf(current, 'set-root-body');
  assert.equal(button.label, 'Set as root body');
  assert.deepEqual(button.edit, { kind: 'action', action: 'set-root-body', label: 'Set as root body' });
  editor.selection.set([uid('b_base')]);
  assert.equal(rowOf(page(), 'set-root-body').label, 'Root body');
  editor.selection.set([uid('b_tip')]);
  const tip = rowOf(page(), 'shapes').items[0];
  assert.deepEqual([tip.label, tip.muted], ['f_tip_0', true]);
});

test('inspector: shared values are shown once, differing ones as MIXED, per vector component', () => {
  const { editor, uid, page, rowOf, model } = setup();
  editor.selection.set([uid('b_pole'), uid('b_tip')]);
  const current = page();
  const name = rowOf(current, 'name');
  assert.equal(name.value, MIXED);
  assert.equal(name.text, '');
  assert.equal(rowOf(current, 'linearDamping').value, 0);
  assert.equal(rowOf(current, 'mass').value, MIXED);
  assert.equal(rowOf(current, 'mass').text, '');
  assert.equal(rowOf(current, 'shapes').value, MIXED);
  assert.deepEqual(rowOf(current, 'shapes').items, []);
  assert.equal(rowOf(current, 'set-root-body').label, 'Set as root body');
  assert.deepEqual(sharedValue(model, [uid('b_pole'), uid('b_tip')], 'position'), [0, MIXED]);
  assert.deepEqual(sharedValue(model, [uid('b_pole'), uid('b_tip')], 'bullet'), false);
  assert.equal(sharedValue(model, [uid('b_pole'), uid('b_tip')], 'id'), MIXED);
});

test('inspector: root rows convert units and show balance maxTorque as automatic', () => {
  const { editor, page, rowOf, uid } = setup();
  editor.history.execute(setProps([ROOT_UID], { 'units.pixelsPerMeter': 100, 'channels.gain': 0.25, 'channels.balance': 0.5 }));
  const documentPage = page();
  assert.equal(documentPage.pixelsPerMeter, 100);
  const ppm = rowOf(documentPage, 'units.pixelsPerMeter');
  assert.deepEqual([ppm.label, ppm.value, ppm.unit, ppm.min, ppm.exclusiveMin, ppm.text], ['Pixels per meter', 100, 'px/m', 0, true, '100']);
  const gravity = rowOf(documentPage, 'preview.gravity');
  assert.deepEqual([gravity.label, gravity.unit, gravity.text], ['Preview gravity', 'm/s²', ['0', '-10']]);
  editor.selection.set([ROOT_UID]);
  const current = page();
  assert.equal(current.pixelsPerMeter, 100);
  const gain = rowOf(current, 'channels.gain');
  assert.deepEqual([gain.label, gain.value, gain.unit, gain.min, gain.max, gain.animated], ['Gain', 25, '%', 0, 100, true]);
  const balance = rowOf(current, 'channels.balance');
  assert.deepEqual([balance.label, balance.value, balance.unit, balance.min, balance.max, balance.animated], ['Balance', 50, '%', 0, 100, true]);
  assert.equal(balance.key.disabled, true);
  const rootBody = rowOf(current, 'rootBody');
  assert.equal(rootBody.control, 'select');
  assert.equal(rootBody.value, uid('b_base'));
  assert.deepEqual(rootBody.options.map((option) => option.label), ['base', 'pole', 'tip']);
  assert.deepEqual(rootBody.edit, { kind: 'root-body' });
  const torque = rowOf(current, 'balance.maxTorque');
  assert.equal(torque.control, 'readout');
  assert.equal(torque.readOnly, true);
  assert.equal(torque.reason, 'set automatically from the rig');
  assert.match(torque.value, /^auto \(\d+(\.\d+)? N·m\)$/);
  assert.equal(torque.unit, '');
  assert.equal(rowOf(current, 'balance.enabled').value, true);
  assert.equal(rowOf(current, 'balance.damping').unit, '');
  assert.equal(rowOf(current, 'id').reason, 'ids never change');
  assert.equal(rowOf(current, 'position').reason, 'the root transform is locked');
  assert.equal(rowOf(current, 'angle').readOnly, true);
  assert.equal(rowOf(current, 'bodyAngle'), undefined);
  assert.equal(rowOf(current, 'name').readOnly, false);
  assert.equal(rowOf(current, 'rootBody').readOnly, false);
});

test('inspector: a rootBody that is not set shows no value', () => {
  const { editor, page, rowOf } = setup();
  editor.history.execute(setProps([ROOT_UID], { rootBody: null }));
  editor.selection.set([ROOT_UID]);
  assert.equal(rowOf(page(), 'rootBody').value, null);
});

test('inspector: Animate makes non-animated rows read-only and shows root channels at the playhead', () => {
  const { editor, page, rowOf, uid, model } = setup();
  editor.actions.run('mode:animate');
  editor.modes.setPlayhead(1);
  editor.selection.set([ROOT_UID]);
  const root = page();
  const strength = rowOf(root, 'channels.strength');
  assert.equal(strength.readOnly, false);
  assert.equal(strength.reason, null);
  assert.equal(strength.edit.kind, 'channel-key');
  near(strength.value, 37.5);
  assert.equal(strength.text, '37.5');
  assert.equal(strength.key.state, 'outlined');
  const gain = rowOf(root, 'channels.gain');
  near(gain.value, 100);
  assert.equal(gain.readOnly, true);
  assert.equal(gain.reason, 'click ◇ to animate this channel');
  assert.equal(gain.key.state, 'empty');
  assert.equal(gain.key.disabled, false);
  const bodyAngle = rowOf(root, 'bodyAngle');
  assert.equal(bodyAngle.readOnly, true);
  assert.equal(bodyAngle.reason, 'key angles with Pose or Key selected');
  near(bodyAngle.value, 90);
  assert.equal(bodyAngle.unit, '°');
  assert.equal(bodyAngle.edit, null);
  assert.equal(rowOf(root, 'name').readOnly, true);
  assert.equal(rowOf(root, 'name').reason, 'only in Edit mode');
  assert.equal(rowOf(root, 'id').reason, 'ids never change');
  assert.equal(model.prop(ROOT_UID, 'channels.strength'), 1);
  editor.selection.set([uid('b_pole')]);
  const body = page();
  assert.equal(rowOf(body, 'position'), undefined);
  assert.equal(rowOf(body, 'linearDamping').reason, 'only in Edit mode');
  assert.equal(rowOf(body, 'shapes').readOnly, false);
  editor.selection.set([ROOT_UID]);
  editor.modes.setPlayhead(2);
  assert.equal(page().structure, root.structure);
  near(rowOf(page(), 'channels.strength').value, 25);
  editor.actions.run('mode:edit');
  assert.notEqual(page().structure, root.structure);
  assert.equal(rowOf(page(), 'bodyAngle'), undefined);
  assert.equal(rowOf(page(), 'channels.strength').value, 100);
});

test('inspector: playhead channels are cached per model change, clip and time', () => {
  const { editor, model } = setup();
  editor.actions.run('mode:animate');
  editor.modes.setPlayhead(1);
  let evaluations = 0;
  const children = model.children.bind(model);
  model.children = (uid, collection) => {
    if (collection === 'clips') evaluations += 1;
    return children(uid, collection);
  };
  const clip = editor.modes.clip;
  const render = (time) => rootPage(ctxOf(editor, 'root', [ROOT_UID], { animate: { clip, time } }));
  const cost = (time) => {
    const before = evaluations;
    render(time);
    return evaluations - before;
  };
  const full = cost(1);
  assert.ok(full > 0);
  assert.equal(cost(1), 0);
  assert.equal(cost(2), full);
  assert.equal(cost(2), 0);
  editor.history.execute(setProps([ROOT_UID], { 'channels.gain': 0.5 }));
  assert.equal(cost(2), full);
  assert.equal(cost(2), 0);
});

test('inspector: a failing playhead evaluation falls back to the document values', () => {
  const { editor, model } = setup();
  const children = model.children.bind(model);
  model.children = (uid, collection) => {
    if (collection === 'clips') throw new Error('boom');
    return children(uid, collection);
  };
  const sections = rootPage(ctxOf(editor, 'root', [ROOT_UID], { animate: { clip: 1, time: 0 } }));
  const rows = sections.flatMap((section) => section.rows);
  assert.equal(rows.find((row) => row.id === 'bodyAngle'), undefined);
  assert.ok(rows.find((row) => row.id === 'channels.strength'));
});

test('inspector: Simulate shows document values, every field read-only', () => {
  const { editor, page, rowOf } = setup();
  editor.modes.startSimulate();
  editor.selection.set([ROOT_UID]);
  const current = page();
  const rows = current.sections.flatMap((section) => section.rows);
  assert.ok(rows.every((row) => row.readOnly));
  assert.equal(rowOf(current, 'channels.strength').value, 100);
  assert.equal(rowOf(current, 'channels.strength').reason, 'only in Edit mode');
  assert.equal(rowOf(current, 'bodyAngle'), undefined);
});

test('inspector: during a gesture fields are read-only without a mode reason', () => {
  const { editor, page, rowOf, uid } = setup();
  editor.selection.set([uid('b_pole')]);
  const before = page();
  editor.history.beginGesture();
  const current = page();
  assert.equal(rowOf(current, 'name').readOnly, true);
  assert.equal(rowOf(current, 'name').reason, null);
  assert.equal(rowOf(current, 'id').reason, 'ids never change');
  assert.equal(rowOf(current, 'shapes').readOnly, false);
  assert.notEqual(current.structure, before.structure);
  editor.history.cancelGesture();
  assert.equal(page().structure, before.structure);
});

test('inspector: the structure ignores values and follows selection and mode', () => {
  const { editor, page, uid } = setup();
  editor.selection.set([uid('b_pole')]);
  const before = page();
  editor.history.execute(setProps([uid('b_pole')], { name: 'mast', linearDamping: 2 }));
  const renamed = page();
  assert.equal(renamed.structure, before.structure);
  assert.equal(renamed.title, 'Body · mast');
  editor.selection.set([uid('b_tip')]);
  assert.notEqual(page().structure, before.structure);
});

test('editCommand: props edits convert display units and label the undo step', () => {
  const { editor, page, rowOf, model, uid } = setup();
  const { history } = editor;
  const opts = { pixelsPerMeter: 32 };
  const documentPage = page();
  editor.selection.set([ROOT_UID]);
  const root = page();
  history.execute(editCommand(model, rowOf(root, 'name').edit, 'doll', opts));
  assert.equal(model.prop(ROOT_UID, 'name'), 'doll');
  assert.equal(history.state.undoLabel, 'Rename');
  assert.equal(editCommand(model, rowOf(root, 'name').edit, 'doll', opts), null);
  history.execute(editCommand(model, rowOf(root, 'channels.strength').edit, 50, opts));
  assert.equal(model.prop(ROOT_UID, 'channels.strength'), 0.5);
  assert.equal(history.state.undoLabel, 'Edit strength');
  history.execute(editCommand(model, rowOf(documentPage, 'units.pixelsPerMeter').edit, 64, opts));
  assert.equal(model.prop(ROOT_UID, 'units.pixelsPerMeter'), 64);
  assert.equal(history.state.undoLabel, 'Pixels per meter');
  history.execute(editCommand(model, rowOf(root, 'balance.gain').edit, 4, opts));
  assert.equal(model.prop(ROOT_UID, 'balance.gain'), 4);
  assert.equal(history.state.undoLabel, 'Edit balance gain');
  history.execute(editCommand(model, rowOf(root, 'balance.enabled').edit, false, opts));
  assert.equal(model.prop(ROOT_UID, 'balance.enabled'), false);
  history.execute(editCommand(model, rowOf(documentPage, 'preview.gravity').edit, -9.8, { component: 1, pixelsPerMeter: 32 }));
  assert.deepEqual(model.prop(ROOT_UID, 'preview.gravity'), [0, -9.8]);
  assert.equal(history.state.undoLabel, 'Edit preview gravity');
  editor.selection.set([uid('b_pole'), uid('b_tip')]);
  const bodies = page();
  history.execute(editCommand(model, rowOf(bodies, 'linearDamping').edit, 1.5, opts));
  assert.equal(model.prop(uid('b_pole'), 'linearDamping'), 1.5);
  assert.equal(model.prop(uid('b_tip'), 'linearDamping'), 1.5);
  assert.equal(history.state.undoLabel, 'Edit linear damping');
  history.undo();
  assert.equal(model.prop(uid('b_pole'), 'linearDamping'), 0);
  assert.equal(model.prop(uid('b_tip'), 'linearDamping'), 0);
});

test('editCommand: a mass commit sets every selected body and recomputes the motor torques in one undo step', () => {
  const { editor, model, uid, page, rowOf } = setup();
  const { history } = editor;
  const torque = () => model.prop(uid('j_pole'), 'motor.maxTorque');
  const before = torque();
  editor.selection.set([uid('b_pole'), uid('b_tip')]);
  history.execute(editCommand(model, rowOf(page(), 'mass').edit, 3, { pixelsPerMeter: 32 }));
  assert.deepEqual([model.prop(uid('b_pole'), 'mass'), model.prop(uid('b_tip'), 'mass')], [3, 3]);
  assert.equal(history.state.undoLabel, 'Edit mass');
  assert.ok(torque() > before, `${torque()} vs ${before}`);
  history.undo();
  assert.deepEqual([model.prop(uid('b_pole'), 'mass'), model.prop(uid('b_tip'), 'mass'), torque()], [1.2345, 1, before]);
});

test('editCommand: a vec2 component edit of several objects keeps each other component, in one step', () => {
  const { editor, model, uid } = setup();
  const edit = { kind: 'props', uids: [uid('b_pole'), uid('b_tip')], path: 'position', unit: 'm', label: 'Edit position' };
  editor.history.execute(editCommand(model, edit, 64, { component: 0, pixelsPerMeter: 32 }));
  assert.deepEqual(model.prop(uid('b_pole'), 'position'), [2, 0.7]);
  assert.deepEqual(model.prop(uid('b_tip'), 'position'), [2, 1.3]);
  assert.equal(editor.history.state.undoLabel, 'Edit position');
  editor.history.undo();
  assert.deepEqual(model.prop(uid('b_tip'), 'position'), [0, 1.3]);
  assert.equal(editCommand(model, edit, 0, { component: 0, pixelsPerMeter: 32 }), null);
});

test('editCommand: only props and rest-angle edits are commands', () => {
  const { model, uid } = setup();
  assert.throws(() => editCommand(model, { kind: 'root-body' }, 3, { pixelsPerMeter: 32 }), /not a command/);
  assert.throws(() => editCommand(model, { kind: 'placement', uids: [uid('b_pole')], field: 'angle', label: 'Rotate' }, 3, { pixelsPerMeter: 32 }), /not a command/);
});

test('fieldRow: a path outside the schema needs a control; derived reasons hold in every mode', () => {
  const { editor, uid } = setup();
  const ctx = ctxOf(editor, 'body', [uid('b_pole')]);
  assert.throws(() => fieldRow(ctx, 'nothing'), /Unknown field/);
  const row = fieldRow(ctx, 'mass', { control: 'readout', dataUnit: 'kg', value: 1234.5, reason: 'computed from the shapes' });
  assert.equal(row.value, '1230');
  assert.equal(row.edit, null);
  const locked = fieldRow({ ...ctx, editable: false, reason: null }, 'name');
  assert.equal(locked.readOnly, true);
  assert.equal(locked.reason, null);
  assert.equal(locked.edit.kind, 'props');
  assert.ok(Object.isFrozen(row));
});

function bodyPose(model, uid) {
  return { position: model.prop(uid, 'position'), angle: model.prop(uid, 'angle') };
}

function reverseRig(editor, uid) {
  editor.selection.set([uid('b_tip')]);
  editor.actions.run('set-root-body');
}

test('joint page: sections, display units and the read-only rows', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.history.execute(setProps([uid('j_pole')], { 'limits': { enabled: true, lower: -Math.PI / 6, upper: Math.PI / 4 } }));
  editor.history.execute(setProps([uid('j_pole')], { 'aimAxis': Math.PI / 2 }));
  editor.selection.set([uid('j_pole')]);
  const current = page();
  assert.equal(current.title, 'Joint · pole');
  assert.deepEqual(current.sections.map((section) => section.id), ['joint', 'limits', 'motor', 'aim']);
  const [name, id, type, bodyA, bodyB] = ['name', 'id', 'type', 'bodyA', 'bodyB'].map((path) => rowOf(current, path));
  assert.equal(name.readOnly, false);
  assert.deepEqual([id.readOnly, type.readOnly, type.value], [true, true, 'revolute']);
  assert.deepEqual([bodyA.control, bodyA.value, bodyA.readOnly, bodyA.edit], ['readout', 'base', true, null]);
  assert.deepEqual([bodyB.value, bodyB.readOnly], ['pole', true]);
  const anchor = rowOf(current, 'anchor');
  assert.deepEqual([anchor.unit, anchor.value], ['px', [0, 6.4]]);
  const lower = rowOf(current, 'limits.lower');
  assert.deepEqual([lower.unit, lower.text, lower.max, lower.min], ['°', '-30', 0, undefined]);
  const upper = rowOf(current, 'limits.upper');
  assert.deepEqual([upper.text, upper.min, upper.max], ['45', 0, undefined]);
  assert.equal(rowOf(current, 'limits.enabled').value, true);
  assert.equal(rowOf(current, 'aimAxis').text, '90');
  const torque = rowOf(current, 'motor.maxTorque');
  assert.deepEqual([torque.control, torque.readOnly, torque.reason], ['readout', true, 'set automatically from the rig']);
  assert.match(torque.value, /^auto \(.+ N·m\)$/);
  assert.equal(rowOf(current, 'motor.gain').unit, '1/s');
  assert.equal(rowOf(current, 'motor.maxSpeed').unit, 'rad/s');
  assert.equal(rowOf(current, 'motor.maxSpeed').hint, 'Caps the correction speed only; keyed motion is never slowed by it.');
  assert.equal(rowOf(current, 'motor.gain').hint, undefined);
});

test('joint page: limits are edited in degrees, one undo step, and the schema bounds keep lower <= 0 <= upper', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.selection.set([uid('j_pole')]);
  const opts = { pixelsPerMeter: 32 };
  editor.history.execute(editCommand(model, rowOf(page(), 'limits.enabled').edit, true, opts));
  editor.history.execute(editCommand(model, rowOf(page(), 'limits.lower').edit, -45, opts));
  near(model.prop(uid('j_pole'), 'limits.lower'), -Math.PI / 4);
  assert.equal(editor.history.state.undoLabel, 'Edit limit lower');
  editor.history.execute(editCommand(model, rowOf(page(), 'limits.upper').edit, 90, opts));
  near(model.prop(uid('j_pole'), 'limits.upper'), Math.PI / 2);
  const bounds = page();
  assert.equal(rowOf(bounds, 'limits.lower').max, 0);
  assert.equal(rowOf(bounds, 'limits.upper').min, 0);
  editor.history.undo();
  near(model.prop(uid('j_pole'), 'limits.upper'), 0);
});

test('joint page: an anchor edit moves only the anchor', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.selection.set([uid('j_pole')]);
  const before = ['b_base', 'b_pole', 'b_tip'].map((id) => bodyPose(model, uid(id)));
  editor.history.execute(editCommand(model, rowOf(page(), 'anchor').edit, 32, { component: 0, pixelsPerMeter: 32 }));
  assert.deepEqual(model.prop(uid('j_pole'), 'anchor'), [1, 0.2]);
  assert.equal(editor.history.state.undoLabel, 'Edit anchor');
  assert.deepEqual(['b_base', 'b_pole', 'b_tip'].map((id) => bodyPose(model, uid(id))), before);
});

test('joint page: the rest angle turns the child subtree about the anchor', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.selection.set([uid('j_pole')]);
  const row = rowOf(page(), 'restAngle');
  assert.deepEqual([row.readOnly, row.unit, row.text, row.edit.kind], [false, '°', '28.6', 'rest-angle']);
  const tipBefore = model.prop(uid('b_tip'), 'position');
  editor.history.execute(editCommand(model, row.edit, 90, { pixelsPerMeter: 32 }));
  near(model.prop(uid('b_pole'), 'angle'), Math.PI / 2);
  near(model.prop(uid('b_base'), 'angle'), 0);
  near(model.prop(uid('b_tip'), 'angle'), Math.PI / 2 - 0.5);
  const anchor = model.prop(uid('j_pole'), 'anchor');
  const turn = Math.PI / 2 - 0.5;
  const dx = tipBefore[0] - anchor[0];
  const dy = tipBefore[1] - anchor[1];
  near(model.prop(uid('b_tip'), 'position')[0], anchor[0] + dx * Math.cos(turn) - dy * Math.sin(turn));
  near(model.prop(uid('b_tip'), 'position')[1], anchor[1] + dx * Math.sin(turn) + dy * Math.cos(turn));
  assert.equal(rowOf(page(), 'restAngle').text, '90');
  assert.equal(editor.history.state.undoLabel, 'Edit rest angle');
  assert.equal(editCommand(model, rowOf(page(), 'restAngle').edit, 90, { pixelsPerMeter: 32 }), null);
  editor.history.undo();
  near(model.prop(uid('b_pole'), 'angle'), 0.5);
  assert.deepEqual(model.prop(uid('b_tip'), 'position'), tipBefore);
});

test('joint page: the rest angle of a reversed joint turns the subtree the opposite way', () => {
  const { editor, model, uid, page, rowOf } = setup();
  reverseRig(editor, uid);
  editor.selection.set([uid('j_pole')]);
  const current = page();
  const angleA = model.prop(uid('b_base'), 'angle');
  const angleB = model.prop(uid('b_pole'), 'angle');
  const row = rowOf(current, 'restAngle');
  near(row.value, ((angleB - angleA) * 180) / Math.PI);
  assert.equal(row.readOnly, false);
  const poleBefore = bodyPose(model, uid('b_pole'));
  const tipBefore = bodyPose(model, uid('b_tip'));
  editor.history.execute(editCommand(model, row.edit, 10, { pixelsPerMeter: 32 }));
  near(model.prop(uid('b_pole'), 'angle') - model.prop(uid('b_base'), 'angle'), (10 * Math.PI) / 180);
  near(model.prop(uid('b_pole'), 'angle'), angleB);
  assert.deepEqual(bodyPose(model, uid('b_pole')), poleBefore);
  assert.deepEqual(bodyPose(model, uid('b_tip')), tipBefore);
  assert.notEqual(model.prop(uid('b_base'), 'angle'), angleA);
  editor.history.undo();
  near(model.prop(uid('b_base'), 'angle'), angleA);
});

test('joint page: several joints show MIXED and one rest angle edit is one undo step', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.selection.set([uid('j_pole'), uid('j_tip')]);
  const current = page();
  assert.equal(current.title, '2 joints');
  const row = rowOf(current, 'restAngle');
  assert.equal(row.value, MIXED);
  assert.equal(row.text, '');
  assert.equal(rowOf(current, 'name').value, MIXED);
  assert.equal(rowOf(current, 'bodyA').value, MIXED);
  assert.equal(rowOf(current, 'limits.enabled').value, false);
  editor.history.execute(editCommand(model, row.edit, 20, { pixelsPerMeter: 32 }));
  const rest = (jointId, a, b) => model.prop(uid(b), 'angle') - model.prop(uid(a), 'angle');
  near(rest('j_pole', 'b_base', 'b_pole'), (20 * Math.PI) / 180);
  near(rest('j_tip', 'b_pole', 'b_tip'), (20 * Math.PI) / 180);
  assert.equal(editor.history.state.undoLabel, 'Edit rest angle');
  editor.history.undo();
  assert.notEqual(editor.history.state.undoLabel, 'Edit rest angle');
  near(model.prop(uid('b_pole'), 'angle'), 0.5);
  near(model.prop(uid('b_tip'), 'angle'), 0);
});

test('joint page: the rest angle is read-only without a child body or a placed anchor, and outside Edit mode', () => {
  const { editor, model, uid, page, rowOf } = setup();
  editor.history.execute(setProps([uid('j_pole')], { 'bodyB': 'b_base' }));
  editor.selection.set([uid('j_pole')]);
  const loop = rowOf(page(), 'restAngle');
  assert.deepEqual([loop.readOnly, loop.reason], [true, 'the joint has no child body']);
  assert.throws(() => editor.history.execute(editCommand(model, loop.edit, 5, { pixelsPerMeter: 32 })), /no child body/);
  editor.history.execute(setProps([uid('j_pole')], { 'bodyB': 'b_pole' }));
  editor.history.execute(setProps([uid('j_pole')], { 'anchor': [Number.NaN, 0] }));
  const unplaced = rowOf(page(), 'restAngle');
  assert.deepEqual([unplaced.readOnly, unplaced.reason], [true, 'the joint has no placed anchor']);
  editor.history.execute(setProps([uid('j_pole')], { 'anchor': [0, 0.2] }));
  assert.equal(rowOf(page(), 'restAngle').readOnly, false);
  const clip = model.children(ROOT_UID, 'clips')[0];
  editor.modes.openClip(clip);
  const animate = rowOf(page(), 'restAngle');
  assert.equal(animate.readOnly, true);
  assert.equal(animate.reason, 'only in Edit mode');
});

test('inspector: the Shape page shows name, id, type and the sprite dropdown with (none) first', () => {
  const { editor, uid, page, rowOf, model } = setup();
  const [head, arm] = editor.history.execute(importSpriteAssets(['head.png', 'arm.png']));
  editor.history.execute(setProps([arm], { name: '' }));
  const [a, b] = model.children(uid('b_pole'), 'fixtures');
  editor.selection.set([a]);
  const current = page();
  assert.deepEqual(current.sections.map((section) => [section.id, section.rows.map((row) => row.id)]), [
    ['shape', ['name', 'id', 'shape.type']],
    ['sprite', ['sprite.asset']],
  ]);
  assert.deepEqual([rowOf(current, 'shape.type').text, rowOf(current, 'shape.type').readOnly], ['box', true]);
  const row = rowOf(current, 'sprite.asset');
  assert.deepEqual([row.control, row.value, row.readOnly, row.reason, row.key], ['select', null, false, null, undefined]);
  assert.deepEqual(row.options, [{ value: null, label: '(none)' }, { value: head, label: 'head' }, { value: arm, label: 's_2' }]);
  assert.deepEqual(row.edit, { kind: 'sprite-asset', uids: [a] });
  editor.history.execute(assignSprite([a], arm));
  assert.equal(rowOf(page(), 'sprite.asset').value, arm);
  editor.selection.set([a, b]);
  assert.equal(rowOf(page(), 'sprite.asset').value, MIXED);
  assert.equal(rowOf(page(), 'shape.type').value, MIXED);
  editor.history.execute(assignSprite([b], arm));
  assert.equal(rowOf(page(), 'sprite.asset').value, arm);
});

test('inspector: a sprite commit assigns or clears every shape in one step, and is null when nothing changes', () => {
  const { editor, uid, page, rowOf, model } = setup();
  const [head] = editor.history.execute(importSpriteAssets(['head.png']));
  const shapes = [...model.children(uid('b_pole'), 'fixtures')];
  editor.selection.set(shapes);
  const { edit } = rowOf(page(), 'sprite.asset');
  const options = { pixelsPerMeter: 32 };
  assert.equal(editCommand(model, edit, null, options), null);
  editor.history.execute(editCommand(model, edit, head, options));
  assert.deepEqual(shapes.map((shape) => model.prop(shape, 'sprite.asset')), ['s_1', 's_1']);
  assert.equal(editor.history.state.undoLabel, 'Assign sprite');
  assert.equal(editCommand(model, edit, head, options), null);
  editor.history.execute(editCommand(model, edit, null, options));
  assert.deepEqual(shapes.map((shape) => model.prop(shape, 'sprite.asset')), [null, null]);
  assert.equal(editor.history.state.undoLabel, 'Clear sprite');
  editor.history.undo();
  assert.deepEqual(shapes.map((shape) => model.prop(shape, 'sprite.asset')), ['s_1', 's_1']);
});

test('inspector: Animate shows the document sprite read-only with the mode reason and no key button', () => {
  const { editor, uid, page, rowOf, model } = setup();
  const [head] = editor.history.execute(importSpriteAssets(['head.png']));
  const [shape] = model.children(uid('b_pole'), 'fixtures');
  editor.history.execute(assignSprite([shape], head));
  editor.modes.openClip(model.children(ROOT_UID, 'clips')[0]);
  editor.selection.set([shape]);
  const row = rowOf(page(), 'sprite.asset');
  assert.deepEqual([row.value, row.readOnly, row.reason, row.animated, row.key], [head, true, 'only in Edit mode', false, undefined]);
});

test('inspector: the Sprite asset page shows the source, both sizes and the uses', () => {
  const { editor, uid, page, rowOf, model } = setup();
  const [head, arm] = editor.history.execute(importSpriteAssets(['head.png', 'arm.png']));
  editor.selection.set([head]);
  const missing = page();
  assert.equal(missing.title, 'Sprite asset · head');
  assert.deepEqual(missing.sections.flatMap((section) => section.rows).map((row) => row.id), ['name', 'id', 'src', 'sizePx', 'sizeM', 'usedBy']);
  for (const id of ['sizePx', 'sizeM']) {
    assert.deepEqual([rowOf(missing, id).text, rowOf(missing, id).reason, rowOf(missing, id).readOnly], ['—', 'the image is not loaded', true]);
  }
  assert.deepEqual([rowOf(missing, 'src').text, rowOf(missing, 'src').readOnly], ['sprites/head.png', false]);
  editor.images.set(head, fakeImage('head'));
  assert.deepEqual(['sizePx', 'sizeM'].map((id) => [rowOf(page(), id).text, rowOf(page(), id).unit]), [['64 × 32', 'px'], ['2 × 1', 'm']]);
  assert.equal(rowOf(page(), 'sizePx').reason, 'read from the image');
  editor.history.execute(setProps([ROOT_UID], { 'units.pixelsPerMeter': 30 }));
  assert.equal(rowOf(page(), 'sizeM').text, '2.133 × 1.067');
  assert.equal(rowOf(page(), 'sizePx').text, '64 × 32');
  const [shape] = model.children(uid('b_pole'), 'fixtures');
  editor.history.execute(assignSprite([shape], head));
  editor.history.execute(addSpriteClip(model.prop(shape, 'id'), ['s_1'], { name: 'Run', key: 'run' }));
  assert.deepEqual(rowOf(page(), 'usedBy').items.map((item) => [item.uid, item.label]), [[shape, 'pole_0'], [shape, 'Run · pole_0']]);
  editor.selection.set([head, arm]);
  assert.equal(page().title, '2 sprite assets');
  assert.deepEqual([rowOf(page(), 'usedBy').value, rowOf(page(), 'usedBy').items], [MIXED, []]);
  assert.deepEqual([rowOf(page(), 'sizePx').text, rowOf(page(), 'sizePx').reason], ['—', 'the image is not loaded']);
  assert.equal(inspectorPage({ ...editor, images: undefined }).kind, 'object');
});

test('inspector: a source is stored as typed and leaves the image alone', () => {
  const { editor, page, rowOf, model } = setup();
  const [head] = editor.history.execute(importSpriteAssets(['head.png']));
  const image = fakeImage('head');
  editor.images.set(head, image);
  editor.selection.set([head]);
  editor.history.execute(editCommand(model, rowOf(page(), 'src').edit, ' ../Art/Head.PNG ', { pixelsPerMeter: 32 }));
  assert.equal(model.prop(head, 'src'), ' ../Art/Head.PNG ');
  assert.equal(editor.history.state.undoLabel, 'Edit source');
  assert.equal(editor.images.get(head), image);
  assert.equal(image.releases, 0);
});
