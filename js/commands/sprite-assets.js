import { defaultsOf } from '../../lib/schema.js';
import { ROOT_UID } from '../model/model.js';
import { spriteUsers } from '../model/queries.js';

const IMAGE_TYPES = new Set(['image/png', 'image/webp', 'image/jpeg']);
const IMAGE_EXTENSIONS = new Set(['.png', '.webp', '.jpg', '.jpeg']);
const SRC_FOLDER = 'sprites/';
const SRC_FORBIDDEN = /[\u0000-\u001f\u007f-\u009f<>:"/\\|?*#%]/g;

function splitExtension(fileName) {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? { base: fileName, extension: '' } : { base: fileName.slice(0, dot), extension: fileName.slice(dot) };
}

/**
 * Whether a file is a PNG, WebP or JPEG image, by its MIME type, or by its extension when the type is empty.
 * @param {{ name: string, type: string }} file File name and MIME type.
 * @returns {boolean}
 */
export function isImageFile({ name, type }) {
  if (type) return IMAGE_TYPES.has(type.toLowerCase());
  return IMAGE_EXTENSIONS.has(splitExtension(name).extension.toLowerCase());
}

function firstFree(candidate, isTaken) {
  if (!isTaken(candidate(''))) return candidate('');
  let suffix = 2;
  while (isTaken(candidate(`_${suffix}`))) suffix += 1;
  return candidate(`_${suffix}`);
}

/**
 * Builds a command that appends one sprite asset per file name, in order, named after the file (`sprite_<n>` when the
 * name without extension is empty) with `src` `sprites/<file name>`, characters not allowed in it replaced by `_`. A
 * name or `src` in use (`src` ignoring case) gets `_2`, `_3`, … `run` returns the new uids, in order.
 * @param {ReadonlyArray<string>} fileNames File names with extension, at least one.
 * @param {string} [label] Undo step label.
 * @returns {import('./history.js').Command} The command.
 * @throws {Error} When `run` finds no file names or one that is not a string; nothing is mutated and no id is
 *   allocated then.
 */
export function importSpriteAssets(fileNames, label = 'Import images') {
  const files = Object.freeze([...fileNames]);
  return Object.freeze({
    label,
    run(tx) {
      const { model } = tx;
      if (files.length === 0) throw new Error('importSpriteAssets needs at least one file name');
      if (!files.every((file) => typeof file === 'string')) throw new Error('File names must be strings');
      const assets = model.children(ROOT_UID, 'sprites').map((uid) => model.get(uid).props);
      const names = new Set(assets.map((asset) => asset.name));
      const sources = new Set(assets.map((asset) => String(asset.src).toLowerCase()));
      return files.map((file) => {
        const id = model.nextId('s');
        const { base } = splitExtension(file);
        const stem = base === '' ? `sprite_${id.slice(id.indexOf('_') + 1)}` : base;
        const name = firstFree((suffix) => `${stem}${suffix}`, (value) => names.has(value));
        const path = splitExtension(file.replace(SRC_FORBIDDEN, '_'));
        const src = firstFree(
          (suffix) => `${SRC_FOLDER}${path.base}${suffix}${path.extension}`,
          (value) => sources.has(value.toLowerCase()),
        );
        names.add(name);
        sources.add(src.toLowerCase());
        return tx.add(ROOT_UID, 'sprites', undefined, { type: 'spriteAsset', props: { id, name, src } });
      });
    },
  });
}

function requireAsset(model, uid) {
  if (model.get(uid)?.type !== 'spriteAsset') throw new Error(`Node ${uid} is not a sprite asset`);
}

/**
 * Builds a command that deletes unused sprite assets.
 * @param {ReadonlyArray<number>} uids Sprite asset uids, at least one; repeated uids count once.
 * @param {string} [label] Undo step label.
 * @returns {import('./history.js').Command} The command.
 * @throws {Error} When `run` finds no uids, a uid that is not a sprite asset, or an asset used by a shape or by a clip
 *   key; nothing is mutated then.
 */
export function deleteSpriteAssets(uids, label = 'Delete image') {
  const assets = Object.freeze([...new Set(uids)]);
  return Object.freeze({
    label,
    run(tx) {
      if (assets.length === 0) throw new Error('deleteSpriteAssets needs at least one uid');
      for (const uid of assets) {
        requireAsset(tx.model, uid);
        const { shapes, tracks } = spriteUsers(tx.model, uid);
        if (shapes.length + tracks.length > 0) throw new Error(`Sprite asset ${tx.model.prop(uid, 'id')} is in use`);
      }
      for (const uid of assets) tx.remove(uid);
    },
  });
}

/**
 * Builds a command that sets the sprite asset of shapes. A shape without a sprite gets one with schema defaults; one
 * with a sprite changes only its `asset`, so its placement is kept. `null` sets `asset` to `null` and leaves shapes
 * without a sprite alone.
 * @param {ReadonlyArray<number>} shapeUids Shape uids, at least one.
 * @param {number|null} assetUid Sprite asset uid, or `null` to clear.
 * @param {string} [label] Undo step label; `Assign sprite` or `Clear sprite` when omitted.
 * @returns {import('./history.js').Command} The command.
 * @throws {Error} When `run` finds no shape uids, a uid that is not a shape, or an `assetUid` that is not a sprite
 *   asset; nothing is mutated then.
 */
export function assignSprite(shapeUids, assetUid, label = assetUid === null ? 'Clear sprite' : 'Assign sprite') {
  const shapes = Object.freeze([...shapeUids]);
  return Object.freeze({
    label,
    run(tx) {
      const { model } = tx;
      if (shapes.length === 0) throw new Error('assignSprite needs at least one shape');
      for (const uid of shapes) {
        if (model.get(uid)?.type !== 'shape') throw new Error(`Node ${uid} is not a shape`);
      }
      if (assetUid !== null) requireAsset(model, assetUid);
      const asset = assetUid === null ? null : model.prop(assetUid, 'id');
      for (const uid of shapes) {
        const sprite = model.prop(uid, 'sprite') ?? null;
        if (sprite !== null) tx.set(uid, 'sprite.asset', asset);
        else if (asset !== null) tx.set(uid, 'sprite', { ...defaultsOf('sprite'), asset });
      }
    },
  });
}
