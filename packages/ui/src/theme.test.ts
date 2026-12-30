import { expect, it } from 'vitest';
import { applyThemePreference, readThemePreference, saveThemePreference } from './theme.ts';

function memory() {
  const values = new Map<string, string>();
  return () => ({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  });
}
const blocked = (): never => {
  throw new Error('storage is blocked');
};

it('follows the system until a theme is chosen', () => {
  expect(readThemePreference(memory())).toBe('system');
});

it('keeps each user their own choice', () => {
  const storage = memory();
  saveThemePreference(storage, 'dark', 'asha');
  expect(readThemePreference(storage, 'asha')).toBe('dark');
  expect(readThemePreference(storage, 'ravi')).toBe('system');
});

it('ignores a stored value it does not know', () => {
  expect(readThemePreference(() => ({ getItem: () => 'sepia' }))).toBe('system');
});

it('still works when the device refuses storage', () => {
  expect(readThemePreference(blocked)).toBe('system');
  expect(saveThemePreference(blocked, 'dark')).toBe(false);
});

it('marks the page only for a chosen theme', () => {
  const attributes = new Map<string, string>();
  const root = {
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
  };
  applyThemePreference(root, 'dark');
  expect(attributes.get('data-theme')).toBe('dark');
  applyThemePreference(root, 'system');
  expect(attributes.has('data-theme')).toBe(false);
});
