import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = readFileSync(join(process.cwd(), 'src/lib/components/map/frame/frame.css'), 'utf8');

describe('frame.css', () => {
  it('outweighs the fields of the admin around it, and styles none outside the frame', () => {
    const selectors = sheet
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .match(/[^{}]+(?=\{)/g)!
      .map((s) => s.trim())
      .filter((s) => /dl-field|input|select|textarea|label/.test(s));
    expect(selectors.length).toBeGreaterThan(8);
    for (const selector of selectors) expect(selector).toMatch(/^:is\(\.map-frame, #map-frame\)/);
  });
});
