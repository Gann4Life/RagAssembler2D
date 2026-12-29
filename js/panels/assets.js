import { startAssetDrag } from '../asset-drag.js';
import { attachImageDrop } from '../files.js';
import { actionTitle } from '../header.js';
import { assetRows, assetUsage } from '../model/sprites.js';
import { attachTooltip } from '../tooltip.js';

/**
 * @typedef {object} AssetsPanel
 * @property {() => void} destroy Removes listeners, tooltips, timers, the pending frame callback and the panel content.
 */

const HELP_ID = 'assets-list-help';
const HELP_TEXT =
  'Arrow keys, Home and End move and select. Space toggles. Shift click toggles, Control click deselects. '
  + 'Delete removes the selected images. Drag an image onto a shape to assign it, or choose it in the Inspector.';
const EMPTY_TEXT = 'No images. Import PNG, WebP or JPEG files, or drop them here.';
const UNUSED_TEXT = 'Not used';
const NO_IMAGE = 'image not loaded';
const IMPORT_ACTION = Object.freeze({ id: 'import-images', label: 'Import' });
const DELETE_ACTION = Object.freeze({ id: 'delete-image', label: 'Delete image', shortcut: 'Del' });
const RECHECK_MS = 250;

const ICONS = Object.freeze({
  trash: '<path d="M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  missing: '<rect x="4" y="5" width="16" height="14"/><path d="M4 5l16 14M4 19 20 5"/>',
  circle: '<circle cx="12" cy="12" r="7"/>',
  box: '<rect x="5" y="7" width="14" height="10"/>',
  polygon: '<path d="M12 4l7.6 5.5-2.9 9H7.3l-2.9-9z"/>',
  shape: '<path d="M5 18 12 5l7 13z"/>',
});

function svgIcon(doc, markup, className) {
  const icon = doc.createElement('span');
  icon.className = className;
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${markup}</svg>`;
  return icon;
}

function textSpan(doc, className, text) {
  const element = doc.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

function thumbnail(doc, url) {
  if (url === null) return svgIcon(doc, ICONS.missing, 'assets-thumbnail is-missing');
  const image = doc.createElement('img');
  image.className = 'assets-thumbnail';
  image.alt = '';
  image.draggable = false;
  image.src = url;
  return image;
}

function targetIndex(key, index, last) {
  switch (key) {
    case 'ArrowDown':
      return Math.min(index + 1, last);
    case 'ArrowUp':
      return Math.max(index - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

/**
 * Mounts the Assets panel into a dock panel element, replacing its content (`DESIGN.md` §5.6): Import and Delete image,
 * the list of sprite assets and, while one is selected, its uses. Selection goes through `editor.selection`, the buttons
 * run the `import-images` and `delete-image` actions, files dropped on the panel go to `editor.importImages`, and a row
 * can be dragged onto a shape in Edit mode. Never mutates the model itself.
 * @param {HTMLElement} element Panel element given by the dock.
 * @param {import('../editor.js').Editor} editor Editor core.
 * @returns {AssetsPanel}
 */
export function createAssets(element, editor) {
  const { model, selection, actions, history, modes, images } = editor;
  const doc = element.ownerDocument;
  const view = doc.defaultView;

  const importButton = doc.createElement('button');
  importButton.type = 'button';
  importButton.className = 'hierarchy-button assets-import';
  importButton.textContent = 'Import';

  const deleteButton = doc.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'hierarchy-button is-icon';
  deleteButton.setAttribute('aria-label', DELETE_ACTION.label);
  deleteButton.append(svgIcon(doc, ICONS.trash, 'hierarchy-button-icon'));

  const toolbar = doc.createElement('div');
  toolbar.className = 'hierarchy-toolbar';
  toolbar.append(importButton, deleteButton);

  const list = doc.createElement('ul');
  list.className = 'assets-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Images');
  list.setAttribute('aria-multiselectable', 'true');
  list.setAttribute('aria-describedby', HELP_ID);

  const help = doc.createElement('p');
  help.id = HELP_ID;
  help.className = 'visually-hidden';
  help.textContent = HELP_TEXT;

  const empty = doc.createElement('p');
  empty.className = 'assets-empty';
  empty.textContent = EMPTY_TEXT;

  const usageTitle = doc.createElement('h3');
  usageTitle.className = 'inspector-section-title';
  usageTitle.textContent = 'Used by';
  const usageList = doc.createElement('ul');
  usageList.className = 'inspector-list';
  usageList.setAttribute('aria-label', 'Used by');
  const usage = doc.createElement('section');
  usage.className = 'assets-usage';
  usage.append(usageTitle, usageList);

  element.classList.add('assets-panel');
  element.replaceChildren(toolbar, list, empty, usage, help);

  const rowElements = new Map();
  let rows = [];
  let rovingUid = null;
  let usageSignature = null;
  let pendingReveal = null;
  let selfSelecting = false;
  let lastObjects = selection.objects;
  let frame = 0;
  let recheck = 0;

  const selectedAssets = () => selection.objects.filter((uid) => model.get(uid)?.type === 'spriteAsset');
  const indexOf = (uid) => rows.findIndex((row) => row.uid === uid);

  function select(change) {
    selfSelecting = true;
    try {
      change();
    } finally {
      selfSelecting = false;
    }
  }

  function setRoving(uid) {
    rovingUid = uid;
    for (const [rowUid, li] of rowElements) li.tabIndex = rowUid === uid ? 0 : -1;
  }

  function createRow(uid) {
    const li = doc.createElement('li');
    li.className = 'assets-row';
    li.setAttribute('role', 'option');
    li.dataset.uid = String(uid);
    li.draggable = true;
    li.tabIndex = -1;
    return li;
  }

  function updateRow(li, row, selected) {
    const signature = JSON.stringify(row);
    if (li.dataset.signature !== signature) {
      li.dataset.signature = signature;
      li.replaceChildren(
        thumbnail(doc, row.url),
        textSpan(doc, row.muted ? 'assets-name is-muted' : 'assets-name', row.label),
        textSpan(doc, 'assets-src', row.src),
      );
      li.setAttribute('aria-label', [row.label, row.src, ...(row.url === null ? [NO_IMAGE] : [])].join(', '));
    }
    li.setAttribute('aria-selected', String(selected.has(row.uid)));
  }

  function renderUsage(assets) {
    usage.hidden = assets.length === 0;
    const items = assetUsage(model, assets);
    const signature = JSON.stringify(items);
    if (signature === usageSignature) return;
    usageSignature = signature;
    if (items.length === 0) {
      const none = doc.createElement('li');
      none.className = 'inspector-list-mixed';
      none.textContent = UNUSED_TEXT;
      usageList.replaceChildren(none);
      return;
    }
    usageList.replaceChildren(...items.map((entry) => {
      const item = doc.createElement('li');
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'inspector-list-item';
      if (entry.uid === null) button.setAttribute('aria-disabled', 'true');
      button.append(
        svgIcon(doc, ICONS[entry.icon] ?? ICONS.shape, 'inspector-icon'),
        textSpan(doc, entry.muted ? 'inspector-list-label is-muted' : 'inspector-list-label', entry.label),
      );
      button.addEventListener('click', () => {
        if (entry.uid === null || !model.get(entry.uid)) return;
        selection.set([entry.uid]);
        rowElements.get(rovingUid)?.focus({ preventScroll: true });
      });
      item.append(button);
      return item;
    }));
  }

  function render() {
    const active = doc.activeElement;
    const focusedUid = active?.parentElement === list ? Number(active.dataset.uid) : null;
    const focusedIndex = focusedUid === null ? -1 : indexOf(focusedUid);
    const rovingIndex = indexOf(rovingUid);

    rows = assetRows(model, images);
    const uids = new Set(rows.map((row) => row.uid));
    for (const [uid, li] of [...rowElements]) {
      if (uids.has(uid)) continue;
      li.remove();
      rowElements.delete(uid);
    }
    const selected = new Set(selection.objects);
    rows.forEach((row, index) => {
      let li = rowElements.get(row.uid);
      if (!li) {
        li = createRow(row.uid);
        rowElements.set(row.uid, li);
      }
      updateRow(li, row, selected);
      const current = list.children[index] ?? null;
      if (current !== li) list.insertBefore(li, current);
    });
    empty.hidden = rows.length > 0;

    const near = (index) => (rows.length === 0 ? null : rows[Math.min(Math.max(index, 0), rows.length - 1)].uid);
    setRoving(uids.has(rovingUid) ? rovingUid : near(focusedIndex < 0 ? rovingIndex : focusedIndex));
    if (focusedUid !== null && !uids.has(focusedUid)) (rowElements.get(rovingUid) ?? importButton).focus();
    renderUsage(selectedAssets());
  }

  function flush() {
    if (frame !== 0) view.cancelAnimationFrame(frame);
    frame = 0;
    const reveal = pendingReveal;
    pendingReveal = null;
    render();
    const last = reveal?.findLast((uid) => rowElements.has(uid));
    if (last === undefined) return;
    if (doc.activeElement?.parentElement !== list) setRoving(last);
    rowElements.get(last).scrollIntoView({ block: 'nearest' });
  }

  function schedule() {
    if (frame === 0) frame = view.requestAnimationFrame(flush);
  }

  function refreshButtons() {
    view.clearTimeout(recheck);
    const canImport = actions.isEnabled(IMPORT_ACTION.id);
    importButton.setAttribute('aria-disabled', String(!canImport));
    deleteButton.setAttribute('aria-disabled', String(!actions.isEnabled(DELETE_ACTION.id)));
    importTooltip.update();
    deleteTooltip.update();
    if (!canImport && actions.reason(IMPORT_ACTION.id) === null) recheck = view.setTimeout(refreshButtons, RECHECK_MS);
  }

  const tooltipOf = (button, action) =>
    attachTooltip(button, () => {
      const enabled = actions.isEnabled(action.id);
      return actionTitle(action, enabled, enabled ? null : actions.reason(action.id));
    }, { placement: 'below' });
  const importTooltip = tooltipOf(importButton, IMPORT_ACTION);
  const deleteTooltip = tooltipOf(deleteButton, DELETE_ACTION);

  const rowOf = (target) => {
    const li = target instanceof view.Element ? target.closest('li.assets-row') : null;
    return li && li.parentElement === list ? li : null;
  };

  importButton.addEventListener('click', () => actions.run(IMPORT_ACTION.id, { label: IMPORT_ACTION.label }));
  const deleteSelected = () => actions.run(DELETE_ACTION.id, { label: DELETE_ACTION.label });
  deleteButton.addEventListener('click', deleteSelected);

  list.addEventListener('click', (event) => {
    const li = rowOf(event.target);
    if (!li) {
      if (event.target === list) select(() => selection.clear());
      return;
    }
    const uid = Number(li.dataset.uid);
    if (!model.get(uid)) return;
    if (event.ctrlKey || event.metaKey) select(() => selection.remove([uid]));
    else if (event.shiftKey) select(() => selection.toggle(uid));
    else select(() => selection.set([uid]));
  });

  list.addEventListener('focusin', (event) => {
    const li = rowOf(event.target);
    if (li) setRoving(Number(li.dataset.uid));
  });

  list.addEventListener('keydown', (event) => {
    if (!rowOf(event.target) || event.altKey) return;
    if (frame !== 0) flush();
    const index = indexOf(rovingUid);
    if (index < 0) return;
    if (event.key === ' ') {
      event.preventDefault();
      select(() => selection.toggle(rovingUid));
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (!event.repeat) deleteSelected();
      return;
    }
    const target = targetIndex(event.key, index, rows.length - 1);
    if (target === null) return;
    event.preventDefault();
    const { uid } = rows[target];
    rowElements.get(uid).focus();
    select(() => selection.set([uid]));
  });

  list.addEventListener('dragstart', (event) => {
    const li = rowOf(event.target);
    if (!li) return;
    if (!modes.can('edit.rest') || history.inGesture) {
      event.preventDefault();
      const reason = modes.reason('edit.rest');
      if (reason) editor.status(`Assign sprite: ${reason}`);
      return;
    }
    startAssetDrag(event, Number(li.dataset.uid));
  });

  const detachDrop = attachImageDrop(
    element,
    (files) => {
      editor.importImages(files).then(refreshButtons);
      refreshButtons();
    },
    () => actions.isEnabled(IMPORT_ACTION.id),
  );

  const onDocument = () => {
    refreshButtons();
    schedule();
  };
  const onSelection = (state) => {
    const previous = new Set(lastObjects);
    lastObjects = state.objects;
    if (!selfSelecting) {
      const added = state.objects.filter((uid) => !previous.has(uid));
      if (added.length > 0) pendingReveal = [...(pendingReveal ?? []), ...added];
    }
    onDocument();
  };

  const unsubscribe = [
    model.on('change', onDocument),
    model.on('reset', onDocument),
    images.on('images', schedule),
    selection.on('selection', onSelection),
    history.on('history', refreshButtons),
    modes.on('mode', refreshButtons),
  ];

  render();
  refreshButtons();

  return {
    destroy() {
      for (const off of unsubscribe) off();
      detachDrop();
      if (frame !== 0) view.cancelAnimationFrame(frame);
      frame = 0;
      view.clearTimeout(recheck);
      importTooltip.detach();
      deleteTooltip.detach();
      element.classList.remove('assets-panel');
      element.replaceChildren();
    },
  };
}
