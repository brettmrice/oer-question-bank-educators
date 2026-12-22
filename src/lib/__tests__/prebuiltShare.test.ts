import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { getAssetUrl } from '@/config/dataSource';
import { decompressLzEncodedBounded } from '@/lib/prebuiltShare';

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
});
