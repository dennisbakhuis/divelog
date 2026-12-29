/** Keeping the reader's place after an action: where the focus goes, and what is in sight. */

const CONTROL =
  'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/**
 * Watch, from the start of an action, whether the owner moves on to another control. The
 * returned function ends the watch and tells whether the focus may still be placed.
 *
 * Safari on iPhone does not focus a tapped button: the focus then sits on the page's frame,
 * which counts as nowhere, and only the press itself tells that the owner went elsewhere.
 */
export function watchFocus(from: Element | null): () => boolean {
  let pressed: Element | null = null;
  const note = (e: Event) => {
    pressed = e.target instanceof Element ? e.target.closest(CONTROL) : null;
  };
  window.addEventListener('pointerdown', note, true);
  return () => {
    window.removeEventListener('pointerdown', note, true);
    const active = document.activeElement;
    const focused = active?.matches(CONTROL) ? active : null;
    return [focused, pressed].every((el) => !el?.isConnected || !!from?.contains(el));
  };
}

const MARGIN = 8;

/**
 * Where something fixed to the top of the page stands, in the coordinates of
 * `getBoundingClientRect`. Those count from the page's viewport, but with the keyboard open
 * Safari counts them from the visible part, which may lie lower.
 */
function pageTop(): number {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;top:0;height:0';
  document.body.append(probe);
  const top = probe.getBoundingClientRect().top;
  probe.remove();
  return top;
}

function scrollIntoSight(el: Element, bar: Element | null | undefined) {
  if (!el.isConnected) return;
  const fixed = pageTop();
  const start = fixed + (window.visualViewport?.offsetTop ?? 0);
  const adminBar = parseFloat(
    document.documentElement.style.getPropertyValue('--dl-admin-bar-h') || '0',
  );
  // With the keyboard open the visible part can start below the admin bar.
  const top = Math.max(start, fixed + adminBar) + MARGIN;
  const end = start + (window.visualViewport?.height ?? window.innerHeight);
  const bottom = Math.min(end, bar?.getBoundingClientRect().top ?? end) - MARGIN;
  const box = el.getBoundingClientRect();
  if (box.top >= top && box.bottom <= bottom) return;
  // Too tall for the room there is: its top matters most.
  const by = box.top < top ? box.top - top : Math.min(box.bottom - bottom, box.top - top);
  window.scrollBy({ top: by });
}

const TAKES_OVER = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const;

/** Call `stop` after `ms`, or as soon as the owner scrolls or types: then the page is theirs. */
function untilOwnerActs(ms: number, stop: (acted: boolean) => void) {
  const end = (acted: boolean) => {
    clearTimeout(timer);
    for (const type of TAKES_OVER) window.removeEventListener(type, act, true);
    stop(acted);
  };
  const act = () => end(true);
  const timer = setTimeout(() => end(false), ms);
  for (const type of TAKES_OVER) window.addEventListener(type, act, true);
}

/** How long a phone's keyboard may take to open after a focus. */
const KEYBOARD_MS = 1000;

/**
 * Scroll `el` into sight between the admin bar and `bar` (a bar that sticks to the bottom) or
 * the keyboard, also one that opens just after. Nothing moves when it is in sight already.
 */
export function reveal(el: Element, bar?: Element | null): void {
  scrollIntoSight(el, bar);
  const viewport = window.visualViewport;
  if (!viewport) return;
  const again = () => scrollIntoSight(el, bar);
  viewport.addEventListener('resize', again);
  untilOwnerActs(KEYBOARD_MS, (acted) => {
    viewport.removeEventListener('resize', again);
    // Safari scrolls by itself while the keyboard opens, now and then to the wrong place.
    if (!acted) again();
  });
}

/** How long a page that just opened may still move: fonts, the admin bar, what loads above. */
const SETTLE_MS = 3000;

/** Scroll to `el` as the page's starting place, and hold it there while the page settles. */
export function landOn(el: Element): void {
  const land = () => el.scrollIntoView?.({ block: 'start' });
  land();
  const bar = new MutationObserver(land);
  bar.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  const page = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(land);
  page?.observe(document.body);
  untilOwnerActs(SETTLE_MS, () => {
    bar.disconnect();
    page?.disconnect();
  });
}
