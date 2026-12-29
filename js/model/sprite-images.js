import { Emitter } from '../../lib/emitter.js';

/**
 * Image of a sprite asset in the editor session.
 * @typedef {object} SpriteImage
 * @property {number} width Native width, px.
 * @property {number} height Native height, px.
 * @property {Blob} blob Copy of the imported bytes.
 * @property {ImageBitmap} source Decoded image for the viewport.
 * @property {string} url Object URL of `blob`, for thumbnails.
 * @property {() => void} release Frees the image; it cannot be used afterwards.
 */

/**
 * Session images by sprite asset uid (`DESIGN.md` §2.3), outside the document and the undo history: images of removed
 * assets are kept, so undo and redo bring an asset back with its image. A model `reset` drops and releases all of them.
 * Emits `images` with `{ released: SpriteImage[] }` before releasing, so listeners can stop using those images.
 */
export class SpriteImages {
  #images = new Map();
  #emitter = new Emitter();

  /**
   * Creates an empty store and subscribes to the model's `reset` event.
   * @param {import('./model.js').Model} model Document model.
   */
  constructor(model) {
    model.on('reset', () => {
      const released = [...this.#images.values()];
      this.#images.clear();
      this.#publish(released);
    });
  }

  /**
   * Image of a sprite asset.
   * @param {number} uid Sprite asset uid.
   * @returns {SpriteImage|null} The image, or `null` when the session has none.
   */
  get(uid) {
    return this.#images.get(uid) ?? null;
  }

  /**
   * Whether a sprite asset has an image.
   * @param {number} uid Sprite asset uid.
   * @returns {boolean}
   */
  has(uid) {
    return this.#images.has(uid);
  }

  /**
   * Stores the image of a sprite asset and takes ownership of it. Another image already stored for it is released.
   * @param {number} uid Sprite asset uid.
   * @param {SpriteImage} image Image to store.
   * @returns {void}
   */
  set(uid, image) {
    const previous = this.get(uid);
    if (previous === image) return;
    this.#images.set(uid, image);
    this.#publish(previous === null ? [] : [previous]);
  }

  /**
   * Subscribes to `images` events.
   * @param {'images'} type Event type.
   * @param {(payload: { released: ReadonlyArray<SpriteImage> }) => void} fn Listener.
   * @returns {() => void} Function that unsubscribes the listener.
   */
  on(type, fn) {
    return this.#emitter.on(type, fn);
  }

  /**
   * Unsubscribes a listener.
   * @param {'images'} type Event type.
   * @param {(payload: { released: ReadonlyArray<SpriteImage> }) => void} fn Listener.
   * @returns {void}
   */
  off(type, fn) {
    this.#emitter.off(type, fn);
  }

  #publish(released) {
    try {
      this.#emitter.emit('images', Object.freeze({ released: Object.freeze([...released]) }));
    } finally {
      for (const image of released) image.release();
    }
  }
}
