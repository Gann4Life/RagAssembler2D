import { ROOT_UID } from '../model/model.js';
import { MIXED, fieldRow } from './rows.js';

function assetOption(model, uid) {
  const name = model.prop(uid, 'name');
  return { value: uid, label: typeof name === 'string' && name !== '' ? name : String(model.prop(uid, 'id') ?? '') };
}

function assetOf(model, uid, assets) {
  const id = model.prop(uid, 'sprite')?.asset ?? null;
  if (id === null) return null;
  return assets.find((asset) => model.prop(asset, 'id') === id) ?? MIXED;
}

/**
 * Sections of the Shape page (`DESIGN.md` §5.7), first part: SHAPE (name, id, type) and SPRITE (the asset dropdown,
 * "(none)" first, by asset uid). Animate shows the document's asset read-only. Pure.
 * @param {import('./rows.js').PageContext} ctx Page context; `uids` are shapes.
 * @returns {ReadonlyArray<import('./rows.js').InspectorSection>} Frozen sections.
 */
export function shapePage(ctx) {
  const { model, uids } = ctx;
  const row = (path, overrides) => fieldRow(ctx, path, overrides);
  const assets = model.children(ROOT_UID, 'sprites');
  const values = uids.map((uid) => assetOf(model, uid, assets));
  const sections = [
    { id: 'shape', label: 'Shape', rows: [row('name'), row('id'), row('shape.type')] },
    {
      id: 'sprite',
      label: 'Sprite',
      rows: [
        row('sprite.asset', {
          label: 'Sprite asset',
          control: 'select',
          value: values.every((value) => value === values[0]) ? values[0] : MIXED,
          options: [{ value: null, label: '(none)' }, ...assets.map((uid) => assetOption(model, uid))],
          animated: false,
          edit: Object.freeze({ kind: 'sprite-asset', uids: Object.freeze([...uids]) }),
        }),
      ],
    },
  ];
  return Object.freeze(sections.map((section) => Object.freeze({ ...section, rows: Object.freeze(section.rows) })));
}
