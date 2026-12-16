import { afterEach, describe, expect, it } from 'vitest';
import Icon from './Icon.svelte';
import { render } from './__fixtures__/test-utils.js';

let destroy: (() => void) | undefined;
afterEach(() => destroy?.());

describe('Icon', () => {
  it.each(['close', 'chevron-down', 'warning', 'expand', 'external', 'arrow-down', 'arrow-up'])(
    'draws %s as a decorative SVG path',
    (name) => {
      const rendered = render(Icon, { name } as never);
      destroy = rendered.destroy;
      const svg = rendered.target.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.querySelector('path')?.getAttribute('d')).toBeTruthy();
    },
  );
});
