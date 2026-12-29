const DRAG_TYPE = `application/x-ragassembler-sprite-${Math.random().toString(36).slice(2)}`;

function carriesAsset(event) {
  return Array.from(event.dataTransfer?.types ?? []).includes(DRAG_TYPE);
}

/**
 * Puts a sprite asset in a drag that is starting, under a type only this page session accepts. Call it from a
 * `dragstart` handler.
 * @param {DragEvent} event The `dragstart` event.
 * @param {number} assetUid Sprite asset uid.
 * @returns {void}
 */
export function startAssetDrag(event, assetUid) {
  event.dataTransfer.setData(DRAG_TYPE, String(assetUid));
  event.dataTransfer.effectAllowed = 'copy';
}

/**
 * Makes `element` accept sprite asset drags over shapes; elsewhere on it the cursor refuses the drop. Other drags are
 * ignored. Never stops propagation.
 * @param {EventTarget} element Drop target.
 * @param {{ shapeAt: (event: DragEvent) => number|null, onHover: (shapeUid: number|null) => void,
 *   onDrop: (assetUid: number, shapeUid: number) => void }} handlers Shape under the pointer; called when the shape
 *   under the drag changes, `null` when it leaves, drops or detaches; called on a drop over a shape.
 * @returns {() => void} Detaches the listeners and clears the hover.
 */
export function attachAssetDrop(element, { shapeAt, onHover, onDrop }) {
  let hovered = null;
  const hover = (uid) => {
    if (uid === hovered) return;
    hovered = uid;
    onHover(uid);
  };
  const onOver = (event) => {
    if (!carriesAsset(event)) return;
    event.preventDefault();
    const uid = shapeAt(event);
    event.dataTransfer.dropEffect = uid === null ? 'none' : 'copy';
    hover(uid);
  };
  const onLeave = (event) => {
    if (!carriesAsset(event)) return;
    if (event.relatedTarget && element.contains?.(event.relatedTarget)) return;
    hover(null);
  };
  const onDropped = (event) => {
    if (!carriesAsset(event)) return;
    event.preventDefault();
    const uid = shapeAt(event);
    hover(null);
    if (uid !== null) onDrop(Number(event.dataTransfer.getData(DRAG_TYPE)), uid);
  };
  const listeners = [['dragenter', onOver], ['dragover', onOver], ['dragleave', onLeave], ['drop', onDropped]];
  for (const [type, listener] of listeners) element.addEventListener(type, listener);
  return () => {
    for (const [type, listener] of listeners) element.removeEventListener(type, listener);
    hover(null);
  };
}
