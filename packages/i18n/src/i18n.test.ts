import { ALL_PERMISSIONS } from '@clinickel/core';
import { describe, expect, it } from 'vitest';
import { plural } from './format.ts';
import { locales, readLocale, saveLocale } from './locales.ts';
import { messages } from './messages.ts';

type Entry = [path: string, text: string];

/** Every sentence of a catalogue; those with a value in them are filled with `⟨x⟩`. */
function entries(node: unknown, path = ''): Entry[] {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node === 'function') return [[path, (node as (value: string) => string)('⟨x⟩')]];
  return Object.entries(node as object).flatMap(([key, child]) => entries(child, `${path}.${key}`));
}

describe('catalogues', () => {
  const english = new Map(entries(messages.en));

  it.each(locales)('%s has every sentence, none empty, each keeping its value', (locale) => {
    const found = new Map(entries(messages[locale]));
    // `short` is optional, and only needed where a language's label is long.
    const required = (map: Map<string, string>) =>
      [...map.keys()].filter((path) => !path.endsWith('.short')).sort();
    expect(required(found)).toEqual(required(english));
    for (const [path, text] of found) {
      expect(text.trim(), path).not.toBe('');
      expect(text.includes('⟨x⟩'), path).toBe(english.get(path)?.includes('⟨x⟩') ?? false);
    }
  });

  it('leaves nothing in English in Hindi', () => {
    const untranslated = entries(messages.hi).filter(
      ([path, text]) => !/\p{Script=Devanagari}/u.test(text) && !path.endsWith('.fullStop'),
    );
    expect(untranslated).toEqual([]);
  });
});

it('has words for every action that can be recorded', () => {
  const actions = ALL_PERMISSIONS.map((permission) => permission.action);
  expect(actions.filter((action) => !Object.hasOwn(messages.en.activity.actions, action))).toEqual(
    [],
  );
});

describe('readLocale', () => {
  const stored = (value: string | null) => () => ({ getItem: () => value });
  const refused = () => {
    throw new Error('refused');
  };

  it('uses the choice saved on the device before the device’s own languages', () => {
    expect(readLocale(stored('en'), ['hi-IN'])).toBe('en');
    expect(readLocale(stored('hi'), ['en-IN'])).toBe('hi');
  });

  it('otherwise takes the first device language we have, else English', () => {
    expect(readLocale(stored(null), ['ta-IN', 'hi-IN', 'en-IN'])).toBe('hi');
    expect(readLocale(stored('xx'), ['ta-IN'])).toBe('en');
    expect(readLocale(refused, ['HI'])).toBe('hi');
  });

  it('survives storage that refuses to save', () => {
    expect(() => saveLocale(refused, 'hi')).not.toThrow();
  });
});

describe('plural', () => {
  const forms = { one: '# token', other: '# tokens' };

  it('follows each language’s rule and groups digits the Indian way', () => {
    expect(plural('en', 1, forms)).toBe('1 token');
    expect(plural('en', 0, forms)).toBe('0 tokens');
    expect(plural('hi', 0, forms)).toBe('0 token');
    expect(plural('en', 125000, forms)).toBe('1,25,000 tokens');
  });
});
