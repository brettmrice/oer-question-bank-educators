import { describe, expect, it } from 'vitest';

import {
  applyAutocompleteSuggestion,
  damerauLevenshteinWithin,
  expandSearchToken,
  getAutocompleteSuggestions,
  VocabularyIndex,
} from '@/lib/fuzzySearch';

const SAMPLE_VOCAB = new VocabularyIndex([
  ['bacillus', 412],
  ['bacilli', 120],
  ['bacitracin', 85],
  ['cocci', 310],
  ['staphylococcus', 500],
  ['igg', 200],
  ['iga', 180],
  ['igm', 175],
  ['glucose', 450],
]);

describe('fuzzySearch', () => {
  it('computes Damerau-Levenshtein distance including transpositions and early exit', () => {
    expect(damerauLevenshteinWithin('bacillus', 'bacillus', 2)).toBe(0);
    expect(damerauLevenshteinWithin('baccillus', 'bacillus', 2)).toBe(1);
    expect(damerauLevenshteinWithin('bacilus', 'bacillus', 2)).toBe(1);
    expect(damerauLevenshteinWithin('baclilus', 'bacillus', 2)).toBe(1);
    expect(damerauLevenshteinWithin('bacilu', 'bacillus', 2)).toBe(2);
    expect(damerauLevenshteinWithin('cocci', 'bacillus', 2)).toBe(3);
  });

  it('expands 4+ char misspelled tokens while keeping 1-3 char clinical acronyms exact', () => {
    expect(expandSearchToken('igg', SAMPLE_VOCAB)).toEqual(['igg']);
    expect(expandSearchToken('baccillus', SAMPLE_VOCAB)).toEqual(['baccillus', 'bacillus']);
    expect(expandSearchToken('bacilus', SAMPLE_VOCAB)).toEqual(['bacilus', 'bacillus', 'bacilli']);
    expect(expandSearchToken('bacilu', SAMPLE_VOCAB)).toEqual(['bacilu', 'bacillus', 'bacilli']);
  });

  it('returns prefix then fuzzy autocomplete suggestions starting at 2+ characters', () => {
    expect(getAutocompleteSuggestions('b', 1, SAMPLE_VOCAB).suggestions).toEqual([]);
    expect(getAutocompleteSuggestions('ba', 2, SAMPLE_VOCAB).suggestions).toEqual([
      'bacillus',
      'bacilli',
      'bacitracin',
    ]);
    expect(getAutocompleteSuggestions('gram baccil', 11, SAMPLE_VOCAB).suggestions).toEqual([
      'bacillus',
      'bacilli',
    ]);
  });

  it('replaces only the active word when applying an autocomplete suggestion', () => {
    const res = applyAutocompleteSuggestion('gram baccil stain', 5, 11, 'bacillus');
    expect(res.nextValue).toBe('gram bacillus stain');
    expect(res.nextCursorPos).toBe(13);
  });

  it('supports bMaxLen prefix distance, long strings > 128 chars, transposed prefixes, and memoized expansion', () => {
    expect(damerauLevenshteinWithin('baci', 'bacillus', 1, 4)).toBe(0);
    expect(damerauLevenshteinWithin('abci', 'bacillus', 1, 4)).toBe(1);
    expect(getAutocompleteSuggestions('abci', 4, SAMPLE_VOCAB).suggestions).toEqual([
      'bacillus',
      'bacilli',
      'bacitracin',
    ]);

    const longWord = `${'a'.repeat(140)}bc`;
    expect(damerauLevenshteinWithin(`${'a'.repeat(140)}cb`, longWord, 1)).toBe(1);

    const first = expandSearchToken('bacilus', SAMPLE_VOCAB);
    const second = expandSearchToken('bacilus', SAMPLE_VOCAB);
    expect(first).toEqual(['bacilus', 'bacillus', 'bacilli']);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
  });
});
