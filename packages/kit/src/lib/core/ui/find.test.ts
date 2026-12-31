import { describe, expect, it } from 'vitest';
import { FIND_LIMIT, findItems } from './find.js';

const items = [
  { id: '1', name: 'Old bus', about: 'Bus, 10 m' },
  { id: '2', name: 'Bus', about: 'Bus, 12 m' },
  { id: '3', name: 'Bicycle', about: 'Bicycle, 6 m', words: ['fiets'] },
  { id: '4', name: 'Cénote', about: 'Station' },
];

const ids = (query: string) => findItems(items, query).map((item) => item.id);

describe('findItems', () => {
  it('lists everything in the order given when nothing is typed', () => {
    expect(ids('  ')).toEqual(['1', '2', '3', '4']);
  });

  it('leaves out what has no name until something is typed, unless there is nothing else', () => {
    const many = [items[0], { id: '9', name: 'Station', about: '12 m', nameless: true }];
    expect(findItems(many, '').map((i) => i.id)).toEqual(['1']);
    expect(findItems(many, 'station').map((i) => i.id)).toEqual(['9']);
    expect(findItems(many.slice(1), '')).toHaveLength(1);
  });

  it('puts a name that starts with the text first', () => {
    expect(ids('bus')).toEqual(['2', '1']);
  });

  it('finds by kind, other words and without accents', () => {
    expect(ids('fiets')).toEqual(['3']);
    expect(ids('cenote')).toEqual(['4']);
    expect(ids('bus 12')).toEqual(['2']);
  });

  it('shows no more than eight results', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, name: 'Ton', about: '' }));
    expect(findItems(many, 'ton')).toHaveLength(FIND_LIMIT);
    expect(findItems(many, '')).toHaveLength(20);
  });
});
