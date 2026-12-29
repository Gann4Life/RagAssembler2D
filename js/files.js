/** File picker filter for `.rag.json` files. */
export const RAG_FILE_ACCEPT = '.rag.json,.json';

/** File picker filter for the images of sprite assets. */
export const IMAGE_FILE_ACCEPT = 'image/png,image/webp,image/jpeg,.png,.webp,.jpg,.jpeg';

const REVOKE_DELAY_MS = 1000;

function carriesFiles(event) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

function pickFiles(doc, accept, multiple) {
  return new Promise((resolve) => {
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (multiple) input.multiple = true;
    input.hidden = true;
    const settle = (files) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => settle(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => settle([]));
    doc.body.append(input);
    input.click();
  });
}

/**
 * Shows the browser file picker for one file. The input is attached hidden to the body while the picker is open and removed when it settles. Call it directly from a click or key handler: the picker needs the
 * user activation.
 * @param {Document} doc The document that creates the input.
 * @param {string} accept Value of the input's `accept` attribute.
 * @returns {Promise<string|null>} The chosen file's text, `null` when the user cancels or chooses nothing; rejects
 *   when the file cannot be read.
 */
export async function pickTextFile(doc, accept) {
  const [file] = await pickFiles(doc, accept, false);
  return file === undefined ? null : file.text();
}

/**
 * Shows the browser file picker for any number of PNG, WebP and JPEG files. Call it directly from a click or key
 * handler: the picker needs the user activation.
 * @param {Document} doc The document that creates the input.
 * @returns {Promise<File[]>} The chosen files, empty when the user cancels or chooses nothing. It may never settle in
 *   a browser that does not report a cancelled picker.
 */
export function pickImageFiles(doc) {
  return pickFiles(doc, IMAGE_FILE_ACCEPT, true);
}

/**
 * Reads and decodes an image file. The result owns a copy of the bytes, so it survives changes of the file.
 * @param {File} file Image file.
 * @returns {Promise<import('./model/sprite-images.js').SpriteImage>} The image; `release` revokes its URL and closes its
 *   bitmap. Rejects when the file cannot be read or decoded.
 */
export async function readImage(file) {
  const blob = new Blob([await file.arrayBuffer()], { type: file.type });
  const source = await createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  return Object.freeze({
    width: source.width,
    height: source.height,
    blob,
    source,
    url,
    release() {
      URL.revokeObjectURL(url);
      source.close();
    },
  });
}
/**
 * Starts the download of a text file through a temporary link and an object URL revoked after one second.
 * @param {Document} doc The document that creates the link.
 * @param {string} fileName Name offered to the browser.
 * @param {string} text File content.
 * @returns {void}
 */
export function downloadText(doc, fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = doc.createElement('a');
  link.href = url;
  link.download = fileName;
  doc.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/**
 * Saves a `.rag.json` text. Where the window has `showSaveFilePicker` it asks the user for the file, suggesting
 * `fileName`, and writes it; otherwise it downloads the file under `fileName` with {@link downloadText}. Call it
 * directly from a click or key handler: the picker needs the user activation.
 * @param {Document} doc The document whose window may offer the save picker.
 * @param {string} fileName Suggested name.
 * @param {string} text File content.
 * @returns {Promise<boolean>} `true` when saved or downloaded, `false` when the user cancelled the picker; rejects
 *   when the file cannot be written.
 */
export async function saveTextFile(doc, fileName, text) {
  const view = doc.defaultView;
  if (typeof view?.showSaveFilePicker !== 'function') {
    downloadText(doc, fileName, text);
    return true;
  }
  let handle;
  try {
    handle = await view.showSaveFilePicker({
      suggestedName: fileName,
      types: [{ description: 'Ragdoll', accept: { 'application/json': ['.rag.json'] } }],
    });
  } catch (error) {
    if (error?.name === 'AbortError') return false;
    throw error;
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(text);
  } catch (error) {
    await writable.abort?.().catch(() => {});
    throw error;
  }
  await writable.close();
  return true;
}

function attachFilesDrop(element, onFiles, enabled) {
  const onDragOver = (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = enabled() ? 'copy' : 'none';
  };
  const onDrop = (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0 && enabled()) onFiles(files);
  };
  element.addEventListener('dragover', onDragOver);
  element.addEventListener('drop', onDrop);
  return () => {
    element.removeEventListener('dragover', onDragOver);
    element.removeEventListener('drop', onDrop);
  };
}

/**
 * Makes `element` accept file drops: a drop carrying files calls `onRead` with a reader of the first file only.
 * Never stops propagation. While `enabled()` is false, file drags show the `none` cursor and drops are swallowed.
 * @param {EventTarget} element Drop target.
 * @param {(read: () => Promise<string>) => *} onRead Receives the reader of the dropped file's text.
 * @param {() => boolean} [enabled] Whether loading is allowed now; always when omitted.
 * @returns {() => void} Detaches the listeners.
 */
export function attachFileDrop(element, onRead, enabled = () => true) {
  return attachFilesDrop(element, ([file]) => onRead(() => file.text()), enabled);
}

/**
 * Makes `element` accept image drops: a drop carrying files calls `onFiles` with all of them, of any type. Never stops
 * propagation. While `enabled()` is false, file drags show the `none` cursor and drops are swallowed.
 * @param {EventTarget} element Drop target.
 * @param {(files: File[]) => *} onFiles Receives the dropped files, at least one.
 * @param {() => boolean} [enabled] Whether importing is allowed now; always when omitted.
 * @returns {() => void} Detaches the listeners.
 */
export function attachImageDrop(element, onFiles, enabled = () => true) {
  return attachFilesDrop(element, onFiles, enabled);
}
/**
 * Refuses file drops that nothing handled, so the browser never opens a dropped file and loses the work. Reads
 * nothing.
 * @param {Document} doc The document to guard.
 * @returns {() => void} Detaches the listeners.
 */
export function blockFileNavigation(doc) {
  const refuse = (event) => {
    if (!carriesFiles(event) || event.defaultPrevented) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  };
  doc.addEventListener('dragover', refuse);
  doc.addEventListener('drop', refuse);
  return () => {
    doc.removeEventListener('dragover', refuse);
    doc.removeEventListener('drop', refuse);
  };
}
