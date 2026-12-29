import { composeTransforms, shapeBounds, shapeFrame, shapeGeometryValid } from '../../lib/geometry.js';
import { ROOT_UID } from './model.js';
import { spriteUsers } from './queries.js';
import { targetOfTrack } from './clip-channels.js';

/**
 * One sprite to draw, in world coordinates.
 * @typedef {object} SpriteDisplay
 * @property {number} shape Uid of the shape that has the sprite.
 * @property {import('./sprite-images.js').SpriteImage|null} image Image to draw, `null` for a placeholder.
 * @property {number} x Sprite center, meters.
 * @property {number} y Sprite center, meters, Y up.
 * @property {number} angle Radians, counter-clockwise.
 * @property {ReadonlyArray<number>} scale `[x, y]` multipliers of the image's native size.
 * @property {Readonly<{ width: number, height: number }>|null} placeholder Placeholder size, meters: the shape's extent
 *   in its local frame; `null` with an image.
 */

/**
 * One row of the Assets panel.
 * @typedef {object} AssetRow
 * @property {number} uid Sprite asset uid.
 * @property {string} label Name, or the id when the name is empty.
 * @property {boolean} muted Whether `label` is the id.
 * @property {string} src Path of the image, relative to the `.rag.json` file.
 * @property {string|null} url Thumbnail URL, `null` when the session has no image.
 */

/**
 * One use of a sprite asset.
 * @typedef {object} UsageItem
 * @property {number|null} uid Shape to select, `null` when a track's target is not a shape.
 * @property {string} label Shape label, or `<clip> · <shape>` for a clip track.
 * @property {boolean} muted Whether `label` is an id.
 * @property {string} icon Shape type, `shape` when unknown.
 */

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPair(value) {
  return Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber);
}

function transformOf({ position, angle }) {
  return isPair(position) && isFiniteNumber(angle) ? { x: position[0], y: position[1], angle } : null;
}

function isFiniteTransform(t) {
  return isFiniteNumber(t?.x) && isFiniteNumber(t.y) && isFiniteNumber(t.angle);
}

function localExtent(shape, frame) {
  const upright = { ...shape, ...(shape.type === 'box' ? { angle: 0 } : {}) };
  const bounds = shapeBounds(upright, { x: -frame.x, y: -frame.y, angle: 0 });
  return Object.freeze({ width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY });
}

function imageOf(model, images, asset) {
  const uid = model.uidOf(asset);
  return uid !== null && model.get(uid).type === 'spriteAsset' ? images.get(uid) : null;
}

function displayOf(model, images, uid, body) {
  const { shape, sprite } = model.get(uid).props;
  if (!sprite || sprite.visible === false || typeof sprite.asset !== 'string') return null;
  if (!shapeGeometryValid(shape) || !isPair(sprite.offset) || !isPair(sprite.scale)) return null;
  if (!isFiniteNumber(sprite.angle) || !isFiniteNumber(sprite.z)) return null;
  const frame = shapeFrame(shape);
  const local = { x: sprite.offset[0], y: sprite.offset[1], angle: sprite.angle };
  const placed = composeTransforms(composeTransforms(body, frame), local);
  if (!isFiniteTransform(placed)) return null;
  const image = imageOf(model, images, sprite.asset);
  const placeholder = image === null ? localExtent(shape, frame) : null;
  const display = Object.freeze({ shape: uid, image, ...placed, scale: Object.freeze([...sprite.scale]), placeholder });
  return { z: sprite.z, display };
}

/**
 * The sprites the viewport draws, bottom to top: by `z`, then document order. Hidden sprites, sprites without an
 * asset, shapes with invalid geometry and non-finite values are left out; an asset without an image, or an unknown
 * one, gives a placeholder. Pure.
 * @param {import('./model.js').Model} model Document model.
 * @param {Pick<import('./sprite-images.js').SpriteImages, 'get'>} images Session images.
 * @param {Map<number, import('../../lib/geometry.js').Transform>|null} [pose] Body transforms by uid, root-local;
 *   bodies missing from it, or all for `null`, are at rest.
 * @returns {SpriteDisplay[]} A new list.
 */
export function spriteDisplays(model, images, pose = null) {
  const root = transformOf(model.get(ROOT_UID).props);
  if (root === null) return [];
  const found = [];
  for (const bodyUid of model.children(ROOT_UID, 'bodies')) {
    const local = pose?.get(bodyUid) ?? transformOf(model.get(bodyUid).props);
    if (!isFiniteTransform(local)) continue;
    const body = composeTransforms(root, local);
    for (const uid of model.children(bodyUid, 'fixtures')) {
      const item = displayOf(model, images, uid, body);
      if (item !== null) found.push(item);
    }
  }
  return found.sort((a, b) => a.z - b.z).map((item) => item.display);
}

function labelOf(model, uid) {
  for (const path of ['name', 'id', 'key']) {
    const value = model.prop(uid, path);
    if (typeof value === 'string' && value !== '') return { label: value, muted: path !== 'name' };
  }
  return { label: '', muted: true };
}

/**
 * Rows of the Assets panel, in `sprites` order. Pure.
 * @param {import('./model.js').Model} model Document model.
 * @param {Pick<import('./sprite-images.js').SpriteImages, 'get'>} images Session images.
 * @returns {AssetRow[]} A new list.
 */
export function assetRows(model, images) {
  return model.children(ROOT_UID, 'sprites').map((uid) => ({
    uid,
    ...labelOf(model, uid),
    src: String(model.prop(uid, 'src') ?? ''),
    url: images.get(uid)?.url ?? null,
  }));
}

function shapeItem(model, uid) {
  const type = model.prop(uid, 'shape.type');
  return { uid, ...labelOf(model, uid), icon: typeof type === 'string' ? type : 'shape' };
}

function trackItem(model, track) {
  const clip = labelOf(model, model.get(track).parent).label;
  const target = targetOfTrack(model, track);
  if (target === null || model.get(target).type !== 'shape') {
    return { uid: null, label: `${clip} · ${model.prop(track, 'target')}`, muted: true, icon: 'shape' };
  }
  const shape = shapeItem(model, target);
  return { ...shape, label: `${clip} · ${shape.label}` };
}

/**
 * Where sprite assets are used: the shapes that show any of them, in document order, then the clip tracks with a key
 * of any of them, in clip order, then track order; each use once. Pure.
 * @param {import('./model.js').Model} model Document model.
 * @param {ReadonlyArray<number>} uids Sprite asset uids.
 * @returns {UsageItem[]} A new list.
 * @throws {Error} When a uid is unknown.
 */
export function assetUsage(model, uids) {
  const users = uids.map((uid) => spriteUsers(model, uid));
  const shapes = new Set(users.flatMap((user) => user.shapes));
  const tracks = new Set(users.flatMap((user) => user.tracks));
  const allShapes = model.children(ROOT_UID, 'bodies').flatMap((body) => model.children(body, 'fixtures'));
  const allTracks = model.children(ROOT_UID, 'clips').flatMap((clip) => model.children(clip, 'tracks'));
  return [
    ...allShapes.filter((uid) => shapes.has(uid)).map((uid) => shapeItem(model, uid)),
    ...allTracks.filter((uid) => tracks.has(uid)).map((uid) => trackItem(model, uid)),
  ];
}
