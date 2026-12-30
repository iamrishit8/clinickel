import { describe, expect, it } from 'vitest';
import { matchesCommand } from './CommandPalette.tsx';

const command = { label: 'Go to Billing', keywords: 'payment receipt' };

describe('matchesCommand', () => {
  it('matches words in any order, in the label or the keywords, in any case', () => {
    expect(matchesCommand(command, 'bill go')).toBe(true);
    expect(matchesCommand(command, 'RECEIPT')).toBe(true);
    expect(matchesCommand(command, '')).toBe(true);
  });

  it('needs every word', () => {
    expect(matchesCommand(command, 'billing pharmacy')).toBe(false);
  });
});
