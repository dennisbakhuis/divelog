/**
 * What the browser does with a map sheet: draw its signs, print it alone on a page, or save it
 * as a picture (shared on a phone, downloaded elsewhere).
 */
import { flushSync, mount, unmount } from 'svelte';
import MapGlyph from './MapGlyph.svelte';
import {
  mapSheet,
  pictureSize,
  resized,
  sheetFileName,
  type Sheet,
  type SheetInput,
  type SheetSign,
} from '#lib/core/map/sheet.js';

/** The signs of the map view, as markup. */
export function signMarkup(): SheetSign {
  const made = new Map<string, string>();
  return (type, kind, color) => {
    const key = `${type}|${kind}|${color}`;
    let markup = made.get(key);
    if (markup === undefined) {
      const target = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const app = mount(MapGlyph, { target, props: { type, objectKind: kind, color, k: 1 } });
      flushSync();
      const comments = document.createTreeWalker(target, NodeFilter.SHOW_COMMENT);
      const found: Node[] = [];
      while (comments.nextNode()) found.push(comments.currentNode);
      for (const comment of found) comment.parentNode?.removeChild(comment);
      // The component's own styles are for the dark page; a printed sheet must not pick them up.
      for (const el of target.querySelectorAll('[class]')) {
        const scoped = [...el.classList].filter((name) => name.startsWith('svelte-'));
        el.classList.remove(...scoped);
      }
      const serializer = new XMLSerializer();
      markup = [...target.children].map((child) => serializer.serializeToString(child)).join('');
      void unmount(app);
      made.set(key, markup);
    }
    return markup;
  };
}

export type SheetSource = Omit<SheetInput, 'sign'>;

export function buildSheet(source: SheetSource): Sheet {
  return mapSheet({ ...source, sign: signMarkup() });
}

const PRINT_ID = 'dl-print-sheet';

function printRules(sheet: Sheet): string {
  const ratio = sheet.width / sheet.height;
  return `
#${PRINT_ID}{display:none}
@media print{
@page{size:A4 ${sheet.landscape ? 'landscape' : 'portrait'};margin:0}
html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;background:#fff!important}
body>:not(#${PRINT_ID}){display:none!important}
#${PRINT_ID}{display:block;width:min(100%,calc(99vh * ${ratio}));margin:0 auto;break-inside:avoid}
#${PRINT_ID}>svg{display:block;width:100%;height:auto}
}`;
}

/**
 * Print the sheet alone: it is put beside the page, which is hidden in print only. It stays
 * until the reader touches the page again, as a phone lays out the print after the call returns.
 */
export function printSheet(sheet: Sheet): void {
  document.getElementById(PRINT_ID)?.remove();
  const holder = document.createElement('div');
  holder.id = PRINT_ID;
  holder.setAttribute('aria-hidden', 'true');
  // The markup is made by `mapSheet`, which escapes every text of the map.
  holder.innerHTML = sheet.svg;
  const style = document.createElement('style');
  style.textContent = printRules(sheet);
  holder.prepend(style);
  document.body.append(holder);
  window.print();
  const done = () => {
    holder.remove();
    for (const type of ['pointerdown', 'keydown'] as const)
      window.removeEventListener(type, done, true);
  };
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, done, true);
}

/** The sheet drawn on a canvas and written as a PNG. */
export async function sheetPng(sheet: Sheet): Promise<Blob> {
  const { width, height } = pictureSize(sheet.width, sheet.height);
  const url = URL.createObjectURL(
    new Blob([resized(sheet, width, height)], { type: 'image/svg+xml;charset=utf-8' }),
  );
  const canvas = document.createElement('canvas');
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The picture could not be drawn.'));
      image.src = url;
    });
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be written.'))),
        'image/png',
      ),
    );
  } finally {
    // Gives the memory of a large canvas back at once on a phone.
    canvas.width = 0;
    canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Give the reader the picture: through the share sheet on a phone that takes files, else as a
 * download. Closing the share sheet is not a failure.
 */
export async function savePicture(sheet: Sheet, title: string): Promise<'shared' | 'downloaded'> {
  const file = new File([await sheetPng(sheet)], sheetFileName(title), { type: 'image/png' });
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'shared';
      // Drawing took longer than a tap may wait for the share sheet.
    }
  }
  download(file);
  return 'downloaded';
}
