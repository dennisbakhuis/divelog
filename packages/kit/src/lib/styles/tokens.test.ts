import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * WCAG 2.2 AA on the default palette (the Sea chart depth zone): text >= 4.5:1,
 * control borders, focus rings and graphic marks >= 3:1. Reads the fallbacks
 * straight from tokens.css, so a palette change that breaks contrast fails here.
 * surface-2 is the raised/selected step: it carries text, text-muted, link and
 * accent2-ink only.
 */

const css = readFileSync(join(process.cwd(), 'src/lib/styles/tokens.css'), 'utf8');

function token(name: string): string {
  const m = css.match(new RegExp(`--dl-${name}:\\s*var\\(--[\\w-]+,\\s*(#[0-9a-f]{6})\\)`, 'i'));
  if (!m) throw new Error(`no hex fallback for --dl-${name}`);
  return m[1];
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const BACKGROUNDS = ['color-bg', 'color-bg-elevated', 'color-surface', 'color-surface-2'];
const GROUNDS = BACKGROUNDS.slice(0, 3);

describe('palette contrast', () => {
  it.each(['color-text', 'color-text-muted', 'color-link', 'color-accent2-ink'])(
    '%s reaches 4.5:1 on every background',
    (fg) => {
      for (const bg of BACKGROUNDS)
        expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['color-text-faint', 'color-accent', 'color-error', 'color-danger', 'color-success'])(
    '%s reaches 4.5:1 on bg, bg-elevated and surface',
    (fg) => {
      for (const bg of GROUNDS) expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('keeps accent2 legible as a mark: 4.5:1 on bg, 3:1 on bg-elevated and surface', () => {
    expect(contrast(token('color-accent2'), token('color-bg'))).toBeGreaterThanOrEqual(4.5);
    for (const bg of GROUNDS)
      expect(contrast(token('color-accent2'), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it('keeps control borders at 3:1 on bg, bg-elevated and surface', () => {
    for (const bg of GROUNDS)
      expect(contrast(token('color-border-control'), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it('keeps the focus ring at 3:1 on every background', () => {
    for (const bg of BACKGROUNDS)
      expect(contrast(token('color-focus-ring'), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it.each([
    'tag-cave',
    'tag-cavern',
    'tag-mine',
    'tag-dpv',
    'tag-wreck',
    'tag-night',
    'tag-deco',
    'tag-deep',
    'tag-drift',
    'tag-boat',
    'tag-training',
    'tag-stage',
  ])('%s reads on bg and bg-elevated (4.5:1) and on surface (3:1)', (tag) => {
    expect(contrast(token(tag), token('color-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(tag), token('color-bg-elevated'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(tag), token('color-surface'))).toBeGreaterThanOrEqual(3);
  });

  it('keeps button, danger, toast and code text readable on their fills', () => {
    expect(contrast(token('color-button-text'), token('color-button-bg'))).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrast(token('color-button-text'), token('color-button-hover')),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-danger-fg'), token('color-danger'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-success-fg'), token('color-success'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('color-code-text'), token('color-code-bg'))).toBeGreaterThanOrEqual(4.5);
  });
});
