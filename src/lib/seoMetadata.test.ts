import { describe, expect, it } from 'vitest';
import { buildSeoAssets } from './seoMetadata';

function parseJsonLd(headMetaHtml: string): {
  '@context': string;
  '@graph': Array<Record<string, unknown>>;
} {
  const match = headMetaHtml.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
  );
  expect(match).not.toBeNull();
  return JSON.parse(match![1]);
}

describe('buildSeoAssets', () => {
  it.each([
    {
      mode: 'learner' as const,
      expectedOrigin: 'https://learners.mlsascp.prof',
      expectedIcon: './logo-learner-400x400.png',
      expectedOgImage: 'https://learners.mlsascp.prof/logo-learner-400x400.png',
      expectedRole: 'student',
      expectedBreadcrumb: 'Learners',
      expectedSibling: 'https://educators.mlsascp.prof/',
    },
    {
      mode: 'educator' as const,
      expectedOrigin: 'https://educators.mlsascp.prof',
      expectedIcon: './logo-educator-400x400.png',
      expectedOgImage: 'https://educators.mlsascp.prof/logo-educator-400x400.png',
      expectedRole: 'teacher',
      expectedBreadcrumb: 'Educators',
      expectedSibling: 'https://learners.mlsascp.prof/',
    },
  ])(
    'generates complete, valid SEO assets for $mode mode',
    ({
      mode,
      expectedOrigin,
      expectedIcon,
      expectedOgImage,
      expectedRole,
      expectedBreadcrumb,
      expectedSibling,
    }) => {
      const assets = buildSeoAssets(mode, '2026-12-23');

      expect(assets.title.length).toBeLessThanOrEqual(60);
      expect(assets.description.length).toBeGreaterThanOrEqual(120);
      expect(assets.description.length).toBeLessThanOrEqual(160);
      expect(assets.siteOrigin).toBe(expectedOrigin);

      // Core meta tags & icons
      expect(assets.headMetaHtml).toContain(
        `<link rel="apple-touch-icon" href="${expectedIcon}" />`,
      );
      expect(assets.headMetaHtml).toContain(
        `<link rel="canonical" href="${expectedOrigin}/" />`,
      );
      expect(assets.headMetaHtml).toContain('<meta name="robots" content="index, follow" />');
      expect(assets.headMetaHtml).toContain(
        `<meta property="og:image" content="${expectedOgImage}" />`,
      );
      expect(assets.headMetaHtml).toContain('<meta property="og:locale" content="en_US" />');
      expect(assets.headMetaHtml).toContain('<meta name="twitter:card" content="summary" />');
      expect(assets.headMetaHtml).toContain(
        `<meta name="twitter:image" content="${expectedOgImage}" />`,
      );

      // Structured data
      const ld = parseJsonLd(assets.headMetaHtml);
      expect(ld['@context']).toBe('https://schema.org');
      expect(Array.isArray(ld['@graph'])).toBe(true);

      const webApp = ld['@graph'].find((n) => n['@type'] === 'WebApplication');
      expect(webApp).toBeDefined();
      expect(webApp?.url).toBe(`${expectedOrigin}/`);
      expect(webApp?.applicationCategory).toBe('EducationalApplication');
      expect(webApp?.isAccessibleForFree).toBe(true);
      expect(webApp?.image).toBe(expectedOgImage);

      const resource = ld['@graph'].find((n) => n['@type'] === 'LearningResource');
      expect(resource).toBeDefined();
      expect(resource?.audience).toEqual([
        {
          '@type': 'EducationalAudience',
          educationalRole: expectedRole,
        },
      ]);

      const breadcrumbs = ld['@graph'].find((n) => n['@type'] === 'BreadcrumbList');
      expect(breadcrumbs).toBeDefined();
      expect(breadcrumbs?.itemListElement).toEqual([
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Laboratory Science OER',
          item: 'https://mlsascp.prof/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: expectedBreadcrumb,
          item: `${expectedOrigin}/`,
        },
      ]);

      // robots.txt
      expect(assets.robotsTxt).toContain('Allow: /');
      expect(assets.robotsTxt).toContain(`Sitemap: ${expectedOrigin}/sitemap.xml`);

      // sitemap.xml
      expect(assets.sitemapXml).toContain(`<loc>${expectedOrigin}/</loc>`);
      expect(assets.sitemapXml).toContain('<lastmod>2026-12-23</lastmod>');

      // llms.txt
      expect(assets.llmsTxt).toContain('## Key Features');
      expect(assets.llmsTxt).toContain('## Core Disciplines');
      expect(assets.llmsTxt).toContain('https://mlsascp.prof/');
      expect(assets.llmsTxt).toContain(expectedSibling);

      // noscriptHtml
      expect(assets.noscriptHtml).toContain('<h1>');
      expect(assets.noscriptHtml).toContain('<h2>Key Features</h2>');
      expect(assets.noscriptHtml).toContain('href="https://mlsascp.prof/"');
      expect(assets.noscriptHtml).toContain(`href="${expectedSibling}"`);
    },
  );
});
