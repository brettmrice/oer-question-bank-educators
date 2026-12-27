import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { getAssetUrl } from '@/config/dataSource';
import {
  decompressLzEncodedBounded,
  parsePrebuiltLocationHash,
} from '@/lib/prebuiltShare';
import { cloneQuizStructure, type QuizStructure } from '@/lib/quizStructure';
import { sanitizeGitHubAvatarUrl } from '@/lib/urlSafety';

describe('prebuiltShare & dataSource security bounds', () => {
  it('round-trips valid LZ-encoded Unicode/JSON payloads and aborts oversized expansions', () => {
    const sample = JSON.stringify({
      title: 'Hematology *CBC* Review 🧪',
      questionIds: ['q_1', 'q_2', 'q_3'],
      description: 'Includes β-thalassemia & microcytosis',
    });
    const encoded = LZString.compressToEncodedURIComponent(sample);
    expect(decompressLzEncodedBounded(encoded, 4096)).toBe(sample);

    const bomb = LZString.compressToEncodedURIComponent('A'.repeat(10_000));
    expect(decompressLzEncodedBounded(bomb, 500)).toBeNull();
  });

  it('rejects path traversal and unsafe schemes in getAssetUrl', () => {
    expect(() => getAssetUrl('../secret.json')).toThrow(/Unsafe asset relative path/);
    expect(() => getAssetUrl('topics/../../etc/passwd')).toThrow(/Unsafe asset relative path/);
    expect(() => getAssetUrl('https://evil.example.com/a.parquet')).toThrow(/Unsafe asset relative path/);
    expect(() => getAssetUrl('//evil.example.com/a.parquet')).toThrow(/Unsafe asset relative path/);
    expect(() => getAssetUrl('topics\\HE_01.parquet')).toThrow(/Unsafe asset relative path/);
    expect(getAssetUrl('topics/HE_01.parquet')).toContain('/topics/HE_01.parquet');
  });

  it('safely handles malformed structure.items in cloneQuizStructure and parsePrebuiltLocationHash', () => {
    expect(cloneQuizStructure({ items: 'not-an-array' } as unknown as QuizStructure)).toBeUndefined();

    const malformed = JSON.stringify({
      title: 'Malformed Structure Quiz',
      questionIds: ['q_1', 'q_2'],
      structure: { items: 'bad' },
      customPoints: { q_1: -5, q_2: 3 },
    });
    const encoded = LZString.compressToEncodedURIComponent(malformed);
    const parsed = parsePrebuiltLocationHash(`#prebuilt=lz:${encoded}&mode=practice`);
    expect(parsed?.payload?.title).toBe('Malformed Structure Quiz');
    expect(parsed?.payload?.structure).toBeUndefined();
    expect(parsed?.payload?.customPoints).toEqual({ q_2: 3 });
  });

  it('blocks prototype-pollution keys in customPoints payloads', () => {
    const raw =
      '{"title":"Proto Test","questionIds":["q_1"],"customPoints":{"__proto__":99,"constructor":5,"prototype":2,"toString":7,"q_1":4}}';
    const encoded = LZString.compressToEncodedURIComponent(raw);
    const parsed = parsePrebuiltLocationHash(`#prebuilt=lz:${encoded}&mode=exam`);
    expect(parsed?.payload?.customPoints).toEqual({ q_1: 4 });
    expect(Object.prototype.hasOwnProperty.call(parsed?.payload?.customPoints ?? {}, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(parsed?.payload?.customPoints ?? {}, 'constructor')).toBe(false);
  });

  it('rejects non-string or blank titles in parsePrebuiltLocationHash and validates GitHub avatar URLs', () => {
    for (const badTitle of [{}, 123, ['arr'], '   ']) {
      const encoded = LZString.compressToEncodedURIComponent(
        JSON.stringify({ title: badTitle, questionIds: ['q_1'] }),
      );
      expect(parsePrebuiltLocationHash(`#prebuilt=lz:${encoded}`)).toBeNull();
    }

    expect(sanitizeGitHubAvatarUrl('https://avatars.githubusercontent.com/u/12345?v=4')).toBe(
      'https://avatars.githubusercontent.com/u/12345?v=4',
    );
    expect(sanitizeGitHubAvatarUrl('https://avatars0.githubusercontent.com/u/1')).toBe(
      'https://avatars0.githubusercontent.com/u/1',
    );
    expect(sanitizeGitHubAvatarUrl('http://avatars.githubusercontent.com/u/1')).toBeNull();
    expect(sanitizeGitHubAvatarUrl('https://user:pass@avatars.githubusercontent.com/u/1')).toBeNull();
    expect(sanitizeGitHubAvatarUrl('https://evilgithubusercontent.com/u/1')).toBeNull();
    expect(sanitizeGitHubAvatarUrl('https://github.com/user.png')).toBeNull();
    expect(sanitizeGitHubAvatarUrl('javascript:alert(1)')).toBeNull();
  });
});
