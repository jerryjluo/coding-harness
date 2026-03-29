import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateFeatureName } from '../names.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('generateFeatureName', () => {
  it('matches expected format: YYYY-MM-DD_HHMMSS-adj-adj-noun', () => {
    const name = generateFeatureName();
    expect(name).toMatch(/^\d{4}-\d{2}-\d{2}_\d{6}-[a-z]+-[a-z]+-[a-z]+$/);
  });

  it('adjectives are sorted alphabetically', () => {
    // Run several times to increase confidence
    for (let i = 0; i < 20; i++) {
      const name = generateFeatureName();
      const parts = name.split('-');
      // After date_HHMMSS- there are 3 words: adj1-adj2-noun
      // The date part is "YYYY-MM-DD_HHMMSS" which splits into ["YYYY", "MM", "DD_HHMMSS", adj1, adj2, noun]
      const adj1 = parts[3];
      const adj2 = parts[4];
      expect(adj1 <= adj2).toBe(true);
    }
  });

  it('produces different names on successive calls', () => {
    const a = generateFeatureName();
    const b = generateFeatureName();
    expect(a).not.toBe(b);
  });

  it('produces deterministic output with fixed Date and Math.random', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T09:30:45.000Z'));

    // Mock Math.random to return fixed values for the 3 picks (adj, adj, noun)
    const randomMock = vi.spyOn(Math, 'random');
    randomMock
      .mockReturnValueOnce(0.0)   // first adjective: index 0 = 'amber'
      .mockReturnValueOnce(0.99)  // second adjective: index 52 = 'zen'
      .mockReturnValueOnce(0.0);  // noun: index 0 = 'anchor'

    const name = generateFeatureName();
    expect(name).toBe('2026-06-15_093045-amber-zen-anchor');
  });
});
