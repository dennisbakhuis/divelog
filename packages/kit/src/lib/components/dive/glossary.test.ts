import { describe, expect, it } from 'vitest';
import { GLOSSARY, glossaryEntry, splitJargon } from './glossary';

describe('glossary', () => {
  it('has unique ids and a short and long text for every entry', () => {
    expect(new Set(GLOSSARY.map((e) => e.id)).size).toBe(GLOSSARY.length);
    for (const e of GLOSSARY) {
      expect(e.short.length).toBeGreaterThan(8);
      expect(e.long.length).toBeGreaterThan(e.short.length);
    }
  });

  it('looks entries up by id', () => {
    expect(glossaryEntry('dpv')?.term).toBe('DPV');
    expect(glossaryEntry('nope')).toBeNull();
  });

  it('finds jargon in a sentence and keeps the rest', () => {
    expect(splitJargon('Back gas · Nitrox 32 · 200 bar')).toEqual([
      { text: 'Back gas · ', id: null },
      { text: 'Nitrox', id: 'nitrox' },
      { text: ' 32 · 200 bar', id: null },
    ]);
    expect(splitJargon('Rebreather')).toEqual([{ text: 'Rebreather', id: 'ccr' }]);
    expect(splitJargon('Open circuit')).toEqual([{ text: 'Open circuit', id: 'oc' }]);
    expect(splitJargon('deco gas').map((p) => p.id)).toEqual(['deco', null]);
  });

  it('leaves words that merely contain a term alone', () => {
    expect(splitJargon('Staged decoration')).toEqual([{ text: 'Staged decoration', id: null }]);
    expect(splitJargon('')).toEqual([]);
  });
});
