import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MapSheet from './MapSheet.svelte';
import { buildSheet, printSheet, savePicture, signMarkup } from './map-sheet.js';
import { normalizeSiteMap } from '#lib/core/dive/sitemap.js';

const map = normalizeSiteMap({
  kind: 'sitemap',
  nodes: [
    { id: 'a', x: 0, y: 0, type: 'entry', label: 'Steps' },
    { id: 'b', x: 80, y: 20, type: 'object', object_kind: 'bus', label: 'Bus' },
  ],
});
const sheet = () => buildSheet({ map, title: 'The lake' });

/** A canvas and an image that jsdom does not draw, noting the size asked for. */
function fakeCanvas() {
  const sizes: [number, number][] = [];
  vi.stubGlobal(
    'Image',
    class {
      onload = () => {};
      set src(_: string) {
        queueMicrotask(() => this.onload());
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect() {},
    drawImage() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done: BlobCallback,
  ) {
    sizes.push([this.width, this.height]);
    done(new Blob(['png'], { type: 'image/png' }));
  });
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  return sizes;
}

function device(coarse: boolean, share?: () => Promise<void>) {
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }));
  const shared = vi.fn(share ?? (() => Promise.resolve()));
  Object.assign(navigator, { share: shared, canShare: () => true });
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return { shared, clicked };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.assign(navigator, { share: undefined, canShare: undefined });
  document.body.replaceChildren();
});

describe('the signs of a sheet', () => {
  it('are those of the map, without the styles of the page', () => {
    const markup = signMarkup()('object', 'bus', null);
    expect(markup).toContain('object');
    expect(markup).toContain('<rect');
    expect(markup).not.toMatch(/svelte-|<!--/);
  });
});

describe('printing', () => {
  it('prints the sheet alone and takes it away when the page is touched again', () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    printSheet(sheet());
    printSheet(sheet());
    const held = document.querySelectorAll('#dl-print-sheet');
    expect(held).toHaveLength(1);
    const rules = held[0].querySelector('style')!.textContent;
    expect(rules).toContain('size:A4 landscape');
    expect(rules).toContain('body>:not(#dl-print-sheet){display:none!important}');
    expect(held[0].querySelector('svg.dl-sheet')).not.toBeNull();
    expect(print).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('pointerdown'));
    expect(document.querySelector('#dl-print-sheet')).toBeNull();
  });
});

describe('saving a picture', () => {
  it('opens the share sheet on a phone, with a large PNG', async () => {
    const sizes = fakeCanvas();
    const { shared, clicked } = device(true);
    await expect(savePicture(sheet(), 'The lake')).resolves.toBe('shared');
    expect(sizes).toEqual([[3600, 2545]]);
    const [{ files }] = shared.mock.calls[0] as unknown as [{ files: File[] }];
    expect(files[0].name).toBe('the-lake.png');
    expect(clicked).not.toHaveBeenCalled();
  });

  it('downloads on a computer', async () => {
    fakeCanvas();
    const { shared, clicked } = device(false);
    await expect(savePicture(sheet(), 'The lake')).resolves.toBe('downloaded');
    expect(shared).not.toHaveBeenCalled();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('downloads when the phone refuses to share, and not when the reader closes it', async () => {
    fakeCanvas();
    const refused = device(true, () => Promise.reject(new DOMException('', 'NotAllowedError')));
    await expect(savePicture(sheet(), 'x')).resolves.toBe('downloaded');
    expect(refused.clicked).toHaveBeenCalledOnce();
    refused.clicked.mockClear();
    const closed = device(true, () => Promise.reject(new DOMException('', 'AbortError')));
    await expect(savePicture(sheet(), 'x')).resolves.toBe('shared');
    expect(closed.clicked).not.toHaveBeenCalled();
  });
});

describe('MapSheet', () => {
  it('offers "Print" and "Save as picture", and says when it fails', () => {
    vi.stubGlobal('print', () => {
      throw new Error('no printer');
    });
    const app = mount(MapSheet, { target: document.body, props: { source: () => ({ map }) } });
    flushSync();
    const buttons = [...document.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Print', 'Save as picture']);
    buttons[0].click();
    flushSync();
    expect(document.querySelector('[role=status]')?.textContent).toBe('Could not make the sheet.');
    void unmount(app);
  });
});
