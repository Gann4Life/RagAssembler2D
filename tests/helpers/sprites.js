/**
 * A session image that counts its releases.
 * @param {string} name Used in the URL.
 * @param {number} [width] Native width, px.
 * @param {number} [height] Native height, px.
 * @returns {import('../../js/model/sprite-images.js').SpriteImage & { releases: number }} The fake image.
 */
export function fakeImage(name, width = 64, height = 32) {
  const image = {
    name,
    width,
    height,
    blob: null,
    source: null,
    url: `blob:${name}`,
    releases: 0,
    release() {
      image.releases += 1;
    },
  };
  return image;
}

/**
 * Command that sets props on a node, for test setup.
 * @param {number} uid Node uid.
 * @param {Object<string, *>} values Values by dotted path.
 * @returns {import('../../js/commands/history.js').Command} The command.
 */
export function setAll(uid, values) {
  return {
    label: 'Set',
    run(tx) {
      for (const [path, value] of Object.entries(values)) tx.set(uid, path, value);
    },
  };
}

/**
 * Command that appends a clip with one `sprite` track, for test setup; `run` returns the track uid.
 * @param {string} target Track target id.
 * @param {ReadonlyArray<string|null>} values Key values, 0.1 s apart.
 * @param {{ name?: string, key?: string }} [clip] Clip name and key.
 * @returns {import('../../js/commands/history.js').Command} The command.
 */
export function addSpriteClip(target, values, { name = 'Walk', key = 'walk' } = {}) {
  return {
    label: 'Add sprite clip',
    run(tx) {
      const clip = tx.add(1, 'clips', undefined, {
        type: 'clip',
        props: { key, name, loop: false, hold: true, layer: 0, blend: 'override', length: 1, fadeIn: 0, fadeOut: 0, speed: 1 },
        children: {
          tracks: [
            {
              type: 'track',
              props: { target, channel: 'sprite' },
              children: { keys: values.map((v, index) => ({ type: 'key', props: { t: index / 10, v, interp: 'step' } })) },
            },
          ],
        },
      });
      return tx.model.children(clip, 'tracks')[0];
    },
  };
}
