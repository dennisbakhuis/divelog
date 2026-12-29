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

/** The top of what the reader sees, in the coordinates of `getBoundingClientRect`. */
function visibleTop(): number {
  // Boxes count from the page's viewport, but with the keyboard open Safari counts them from
  // the visible part. Something fixed at the top tells which.
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;top:0;height:0';
  document.body.append(probe);
  const top = probe.getBoundingClientRect().top;
  probe.remove();
  return top + (window.visualViewport?.offsetTop ?? 0);
}

function scrollIntoSight(el: Element, bar: Element | null | undefined) {
  if (!el.isConnected) return;
  const start = visibleTop();
  const adminBar = parseFloat(
    document.documentElement.style.getPropertyValue('--dl-admin-bar-h') || '0',
  );
  const top = start + adminBar + MARGIN;
  const end = start + (window.visualViewport?.height ?? window.innerHeight);
  const bottom = Math.min(end, bar?.getBoundingClientRect().top ?? end) - MARGIN;
  const box = el.getBoundingClientRect();
  if (box.top >= top && box.bottom <= bottom) return;
  // Too tall for the room there is: its top matters most.
  const by = box.top < top ? box.top - top : Math.min(box.bottom - bottom, box.top - top);
  window.scrollBy({ top: by });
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
  setTimeout(() => viewport.removeEventListener('resize', again), KEYBOARD_MS);
}
