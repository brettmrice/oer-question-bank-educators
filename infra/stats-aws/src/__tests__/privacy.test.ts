import { describe, expect, it } from 'vitest';
import { classifyPortal, sanitizeLabel, stripQueryString, suppressSmallCells } from '../privacy';

describe('privacy helpers', () => {
  it('sanitizes GA4 placeholder labels', () => {
    expect(sanitizeLabel('(not set)', 'Unknown')).toBe('Unknown');
    expect(sanitizeLabel('(other)', 'Other')).toBe('Other');
    expect(sanitizeLabel('   ', 'Unknown')).toBe('Unknown');
    expect(sanitizeLabel('United States')).toBe('United States');
  });

  it('suppresses small cells into Other when combined sum >= threshold', () => {
    const result = suppressSmallCells(
      [
        { label: 'United States', users: 120 },
        { label: 'Canada', users: 14 },
        { label: 'Germany', users: 3 },
        { label: 'Japan', users: 2 },
        { label: 'Brazil', users: 1 },
      ],
      5,
    );
    expect(result.suppressedBuckets).toBe(3);
    expect(result.items).toEqual([
      { label: 'United States', users: 120 },
      { label: 'Canada', users: 14 },
      { label: 'Other', users: 6 },
    ]);
  });

  it('omits Other bucket when combined suppressed sum is still < threshold', () => {
    const result = suppressSmallCells(
      [
        { label: 'United States', users: 50 },
        { label: 'Canada', users: 2 },
      ],
      5,
    );
    expect(result.suppressedBuckets).toBe(1);
    expect(result.items).toEqual([{ label: 'United States', users: 50 }]);
  });

  it('classifies portals from app_mode with hostName fallback', () => {
    expect(classifyPortal('educator', 'mlsascp.prof')).toBe('educator');
    expect(classifyPortal('learner', null)).toBe('learner');
    expect(classifyPortal(null, 'educators.mlsascp.prof')).toBe('educator');
    expect(classifyPortal('(not set)', 'learners.mlsascp.prof')).toBe('learner');
    expect(classifyPortal(null, 'mlsascp.prof')).toBe('landing');
    expect(classifyPortal(null, 'example.com')).toBe('other');
  });

  it('strips query strings and fragments from page paths', () => {
    expect(stripQueryString('/quiz?code=SECRET123#top')).toBe('/quiz');
    expect(stripQueryString('index.html?a=1')).toBe('/index.html');
    expect(stripQueryString('')).toBe('/');
  });
});
