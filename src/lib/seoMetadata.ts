export type AppSeoMode = 'learner' | 'educator';

export interface SeoAssets {
  siteOrigin: string;
  title: string;
  description: string;
  appleTouchIcon: string;
  ogImage: string;
  ogImageAlt: string;
  headMetaHtml: string;
  noscriptHtml: string;
  robotsTxt: string;
  sitemapXml: string;
  llmsTxt: string;
}

const SITE_NAME = 'Laboratory Science Open Educational Resources';
const PORTAL_URL = 'https://mlsascp.prof/';
const LICENSE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
const REPO_URL = 'https://github.com/brettmrice/mls-oer-question-bank';
const LICENSE_BLOB_URL = `${REPO_URL}/blob/main/LICENSE`;

const DISCIPLINES = [
  'Hematology',
  'Clinical Chemistry',
  'Microbiology',
  'Immunohematology',
  'Urinalysis & Body Fluids',
  'Immunology',
  'Molecular Diagnostics',
  'Laboratory Operations',
] as const;

interface ModeConfig {
  siteOrigin: string;
  title: string;
  appName: string;
  breadcrumbLabel: string;
  description: string;
  appleTouchIcon: string;
  ogImage: string;
  ogImageAlt: string;
  educationalRole: 'student' | 'teacher';
  educationalUse: string[];
  learningResourceType: string[];
  featureList: string[];
  siblingUrl: string;
  siblingLabel: string;
  noscriptHeading: string;
  jsNotice: string;
}

const MODE_CONFIGS: Record<AppSeoMode, ModeConfig> = {
  learner: {
    siteOrigin: 'https://learners.mlsascp.prof',
    title: 'Laboratory Science OER | Learners — Free MLS Exam Prep',
    appName: 'Laboratory Science OER — Learner Portal',
    breadcrumbLabel: 'Learners',
    description:
      'Free Medical Laboratory Science (MLS) OER practice question bank and adaptive exam simulator for certification prep. CC0 public domain, no account needed.',
    appleTouchIcon: './logo-learner-400x400.png',
    ogImage: 'https://learners.mlsascp.prof/logo-learner-400x400.png',
    ogImageAlt: 'Laboratory Science OER Learner Portal emblem',
    educationalRole: 'student',
    educationalUse: ['Exam preparation', 'Self-paced practice', 'Adaptive testing'],
    learningResourceType: ['Practice problem', 'Quiz', 'Assessment'],
    featureList: [
      'Self-paced practice quizzes across clinical laboratory science disciplines',
      'Computerized Adaptive Testing (CAT) exam simulations',
      'Detailed answer rationales and topic mastery statistics',
      'Private browser-first storage with no account required',
      'Optional course invite codes and cloud progress sync',
    ],
    siblingUrl: 'https://educators.mlsascp.prof/',
    siblingLabel: 'Educator App',
    noscriptHeading: 'Laboratory Science Open Educational Resource &mdash; Learners',
    jsNotice: 'Please enable JavaScript to launch the interactive study application.',
  },
  educator: {
    siteOrigin: 'https://educators.mlsascp.prof',
    title: 'Laboratory Science OER | Educators — MLS Question Bank',
    appName: 'Laboratory Science OER — Educator App',
    breadcrumbLabel: 'Educators',
    description:
      'Free Medical Laboratory Science (MLS) OER question bank and quiz builder for educators. Blueprint balance, local remixing, and D2L, QTI, Aiken & Word export.',
    appleTouchIcon: './logo-educator-400x400.png',
    ogImage: 'https://educators.mlsascp.prof/logo-educator-400x400.png',
    ogImageAlt: 'Laboratory Science OER Educator App emblem',
    educationalRole: 'teacher',
    educationalUse: ['Quiz building', 'Assessment', 'Curriculum alignment'],
    learningResourceType: ['Question bank', 'Quiz', 'Assessment'],
    featureList: [
      'Browse, filter, and semantically search across 12 laboratory science disciplines',
      'Build blueprint-balanced quizzes with local question remixing',
      'Export to D2L Brightspace, QTI, Aiken, Microsoft Word (.docx), and print',
      'Manage linked courses, assignments, gradebook CSVs, and de-identified peer benchmarks',
      'Private browser-first storage with optional GitHub community collaboration',
    ],
    siblingUrl: 'https://learners.mlsascp.prof/',
    siblingLabel: 'Learner Portal',
    noscriptHeading: 'Laboratory Science Open Educational Resource &mdash; Educators',
    jsNotice: 'Please enable JavaScript to launch the interactive educator application.',
  },
};

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data, null, 2)
    .replace(/</g, '\\u003c')
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n');
}

export function buildSeoAssets(
  mode: AppSeoMode,
  buildDate = new Date().toISOString().slice(0, 10),
): SeoAssets {
  const cfg = MODE_CONFIGS[mode];
  const canonicalUrl = `${cfg.siteOrigin}/`;
  const escapedTitle = escapeHtmlAttr(cfg.title);
  const escapedDescription = escapeHtmlAttr(cfg.description);
  const escapedOgImageAlt = escapeHtmlAttr(cfg.ogImageAlt);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        name: cfg.appName,
        alternateName: cfg.title,
        url: canonicalUrl,
        description: cfg.description,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Any (Web Browser)',
        browserRequirements: 'Requires JavaScript and WebAssembly',
        inLanguage: 'en',
        isAccessibleForFree: true,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        license: LICENSE_URL,
        image: cfg.ogImage,
        featureList: cfg.featureList,
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: PORTAL_URL,
        },
        codeRepository: REPO_URL,
      },
      {
        '@type': 'LearningResource',
        name: cfg.appName,
        url: canonicalUrl,
        description: cfg.description,
        isAccessibleForFree: true,
        license: LICENSE_URL,
        inLanguage: 'en',
        learningResourceType: cfg.learningResourceType,
        educationalUse: cfg.educationalUse,
        audience: [
          {
            '@type': 'EducationalAudience',
            educationalRole: cfg.educationalRole,
          },
        ],
        about: DISCIPLINES.map((name) => ({ '@type': 'Thing', name })),
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: PORTAL_URL,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Laboratory Science OER',
            item: PORTAL_URL,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: cfg.breadcrumbLabel,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };

  const headMetaHtml = [
    `<link rel="apple-touch-icon" href="${cfg.appleTouchIcon}" />`,
    `    <link rel="canonical" href="${canonicalUrl}" />`,
    `    <meta name="description" content="${escapedDescription}" />`,
    `    <meta name="robots" content="index, follow" />`,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:locale" content="en_US" />`,
    `    <meta property="og:site_name" content="${SITE_NAME}" />`,
    `    <meta property="og:title" content="${escapedTitle}" />`,
    `    <meta property="og:description" content="${escapedDescription}" />`,
    `    <meta property="og:url" content="${canonicalUrl}" />`,
    `    <meta property="og:image" content="${cfg.ogImage}" />`,
    `    <meta property="og:image:width" content="400" />`,
    `    <meta property="og:image:height" content="400" />`,
    `    <meta property="og:image:alt" content="${escapedOgImageAlt}" />`,
    `    <meta name="twitter:card" content="summary" />`,
    `    <meta name="twitter:title" content="${escapedTitle}" />`,
    `    <meta name="twitter:description" content="${escapedDescription}" />`,
    `    <meta name="twitter:image" content="${cfg.ogImage}" />`,
    `    <meta name="twitter:image:alt" content="${escapedOgImageAlt}" />`,
    `    <script type="application/ld+json">`,
    serializeJsonLd(jsonLd),
    `    </script>`,
  ].join('\n');

  const featureItemsHtml = cfg.featureList
    .map((item) => `          <li>${escapeHtmlText(item)}</li>`)
    .join('\n');

  const disciplinesText = DISCIPLINES.map((d) => escapeHtmlText(d)).join(', ');

  const noscriptHtml = `<noscript>
      <main>
        <h1>${cfg.noscriptHeading}</h1>
        <p>${escapeHtmlText(cfg.description)}</p>
        <h2>Key Features</h2>
        <ul>
${featureItemsHtml}
        </ul>
        <p>Covers core clinical laboratory science disciplines: ${disciplinesText}.</p>
        <p>Dedicated to the public domain under CC0 1.0 Universal &mdash; free forever with no paywalls or required accounts.</p>
        <nav aria-label="Related portals">
          <ul>
            <li><a href="${PORTAL_URL}">Laboratory Science OER Home</a></li>
            <li><a href="${cfg.siblingUrl}">${cfg.siblingLabel}</a></li>
            <li><a href="${REPO_URL}">GitHub Repository</a></li>
          </ul>
        </nav>
        <p>${cfg.jsNotice}</p>
      </main>
    </noscript>`;

  const robotsTxt = `User-agent: *\nAllow: /\n\nSitemap: ${cfg.siteOrigin}/sitemap.xml\n`;

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${canonicalUrl}</loc>\n    <lastmod>${buildDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;

  const llmsTxt = [
    `# ${cfg.appName}`,
    '',
    `> ${cfg.description}`,
    '',
    '## Key Features',
    '',
    ...cfg.featureList.map((item) => `- ${item}`),
    '',
    '## Core Disciplines',
    '',
    `${DISCIPLINES.join(', ')}, and additional clinical laboratory science areas across 12 disciplines.`,
    '',
    '## Related Portals',
    '',
    `- [Laboratory Science OER Home](${PORTAL_URL})`,
    `- [${cfg.siblingLabel}](${cfg.siblingUrl})`,
    '',
    '## Source & License',
    '',
    `- [GitHub Repository](${REPO_URL})`,
    `- [CC0 1.0 Universal License](${LICENSE_BLOB_URL})`,
    '',
  ].join('\n');

  return {
    siteOrigin: cfg.siteOrigin,
    title: cfg.title,
    description: cfg.description,
    appleTouchIcon: cfg.appleTouchIcon,
    ogImage: cfg.ogImage,
    ogImageAlt: cfg.ogImageAlt,
    headMetaHtml,
    noscriptHtml,
    robotsTxt,
    sitemapXml,
    llmsTxt,
  };
}
