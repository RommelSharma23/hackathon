import { describe, expect, it } from 'vitest';
import { autonomyLevel, judgeSuggestion } from '../src';

describe('autonomyLevel', () => {
  it('starts at 0 with no history and stays there on a small sample', () => {
    expect(autonomyLevel(0, 0)).toBe(0);
    expect(autonomyLevel(9, 0)).toBe(0);
  });
  it('rises with volume and accept rate', () => {
    expect(autonomyLevel(10, 0)).toBe(1);
    expect(autonomyLevel(27, 3)).toBe(2); // 30 decisions, 90%
    expect(autonomyLevel(95, 5)).toBe(3); // 100 decisions, 95%
  });
  it('does not rise when people keep overruling', () => {
    expect(autonomyLevel(7, 3)).toBe(0); // 10 decisions but only 70%
    expect(autonomyLevel(25, 5)).toBe(1); // 30 decisions, 83%: not enough for level 2
  });
  it('falls again when the accept rate drops', () => {
    expect(autonomyLevel(95, 5)).toBe(3);
    expect(autonomyLevel(95, 25)).toBe(0); // 120 decisions but only 79%
  });
});

describe('judgeSuggestion', () => {
  it('counts an applied suggestion as accepted', () => {
    expect(judgeSuggestion({ hadSuggestion: true, status: 'fixed', applied: true })).toBe('accepted');
  });
  it('counts fixing it another way, or waiving it, as overruled', () => {
    expect(judgeSuggestion({ hadSuggestion: true, status: 'fixed', applied: false })).toBe('overridden');
    expect(judgeSuggestion({ hadSuggestion: true, status: 'waived', applied: false })).toBe('overridden');
  });
  it('judges nothing while the issue is still open, or when there was no suggestion', () => {
    expect(judgeSuggestion({ hadSuggestion: true, status: 'open', applied: false })).toBeNull();
    expect(judgeSuggestion({ hadSuggestion: false, status: 'fixed', applied: false })).toBeNull();
  });
});
