import { assetUsage } from '../model/sprites.js';
import { MIXED, fieldRow } from './rows.js';

const NOT_LOADED = 'the image is not loaded';
const FROM_IMAGE = 'read from the image';
const NO_SIZE = '—';
const METER_DECIMALS = 3;

function sizeText(image, scale, decimals) {
  if (image === null) return NO_SIZE;
  return [image.width, image.height].map((side) => String(Number((side * scale).toFixed(decimals)))).join(' × ');
}

/**
 * Sections of the Sprite asset page (`DESIGN.md` §5.7): SPRITE ASSET (name, id, src), IMAGE (native size in px and in
 * meters at the document scale, `—` without an image in the session) and USED BY (the uses of one asset, `—` for
 * several). Pure.
 * @param {import('./rows.js').PageContext} ctx Page context; `uids` are sprite assets.
 * @returns {ReadonlyArray<import('./rows.js').InspectorSection>} Frozen sections.
 */
export function spriteAssetPage(ctx) {
  const { model, uids } = ctx;
  const row = (path, overrides) => fieldRow(ctx, path, overrides);
  const images = uids.map((uid) => ctx.images?.get(uid) ?? null);
  const size = (id, unit, scale, decimals) => {
    const texts = images.map((image) => sizeText(image, scale, decimals));
    return row(id, {
      label: 'Size',
      control: 'readout',
      unit,
      value: texts.every((text) => text === texts[0]) ? texts[0] : MIXED,
      reason: images.includes(null) ? NOT_LOADED : FROM_IMAGE,
      edit: null,
    });
  };
  const single = uids.length === 1;
  const sections = [
    { id: 'spriteAsset', label: 'Sprite asset', rows: [row('name'), row('id'), row('src', { label: 'Source', commitLabel: 'Edit source' })] },
    { id: 'image', label: 'Image', rows: [size('sizePx', 'px', 1, 0), size('sizeM', 'm', 1 / ctx.pixelsPerMeter, METER_DECIMALS)] },
    {
      id: 'usedBy',
      label: 'Used by',
      rows: [
        row('usedBy', {
          label: 'Used by',
          control: 'list',
          value: single ? null : MIXED,
          items: single ? assetUsage(model, uids) : [],
          modeFree: true,
          edit: Object.freeze({ kind: 'select' }),
        }),
      ],
    },
  ];
  return Object.freeze(sections.map((section) => Object.freeze({ ...section, rows: Object.freeze(section.rows) })));
}
