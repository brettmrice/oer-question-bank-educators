import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { buildSeoAssets } from './src/lib/seoMetadata.ts';

function extractOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl.trim()).origin;
  } catch {
    return null;
  }
}

function buildProductionCsp(isLearner: boolean, env: Record<string, string>): string {
  const hasGa = /^G-[A-Z0-9]+$/i.test((env.VITE_GA_MEASUREMENT_ID || '').trim());
  const scriptOrigins = ["'self'", "'wasm-unsafe-eval'"];
  const imgOrigins = [
    "'self'",
    'data:',
    'blob:',
    'https://avatars.githubusercontent.com',
    'https://*.githubusercontent.com',
  ];
  const connectOrigins = new Set<string>([
    "'self'",
    'https://api.github.com',
    'https://gist.githubusercontent.com',
    'https://raw.githubusercontent.com',
    'https://huggingface.co',
    'https://*.huggingface.co',
    'https://*.hf.co',
    'https://*.mlsascp.prof',
  ]);
  for (const envUrl of [
    env.VITE_DATA_BASE_URL,
    env.VITE_OAUTH_RELAY_URL,
    env.VITE_LEARNER_API_URL,
  ]) {
    const origin = extractOrigin(envUrl);
    if (origin) connectOrigins.add(origin);
  }
  if (hasGa) {
    scriptOrigins.push('https://www.googletagmanager.com');
    imgOrigins.push(
      'https://www.google-analytics.com',
      'https://*.google-analytics.com',
      'https://www.googletagmanager.com',
    );
    connectOrigins.add('https://www.google-analytics.com');
    connectOrigins.add('https://*.google-analytics.com');
    connectOrigins.add('https://*.analytics.google.com');
    connectOrigins.add('https://www.googletagmanager.com');
  }

  return [
    "default-src 'self'",
    `script-src ${scriptOrigins.join(' ')}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgOrigins.join(' ')}`,
    "font-src 'self' data:",
    isLearner ? "frame-src 'none'" : 'frame-src https://giscus.app',
    `connect-src ${Array.from(connectOrigins).join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isLearner = mode === 'learner' || env.VITE_APP_MODE === 'learner';
  const seo = buildSeoAssets(isLearner ? 'learner' : 'educator');

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'html-title-and-csp-by-mode',
        transformIndexHtml: {
          order: 'post',
          handler(html, ctx) {
            let nextHtml = html.replace(/<title>.*?<\/title>/, `<title>${seo.title}</title>`);
            nextHtml = nextHtml.replace(/<meta\s+name="description"[\s\S]*?\/>/, seo.headMetaHtml);
            nextHtml = nextHtml.replace('<div id="root"></div>', `<div id="root"></div>\n    ${seo.noscriptHtml}`);
            if (!ctx.server) {
              const cspMeta = `\n    <meta http-equiv="Content-Security-Policy" content="${buildProductionCsp(isLearner, env)}" />`;
              nextHtml = nextHtml.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />${cspMeta}`);
            }
            return nextHtml;
          },
        },
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'robots.txt',
            source: seo.robotsTxt,
          });
          this.emitFile({
            type: 'asset',
            fileName: 'sitemap.xml',
            source: seo.sitemapXml,
          });
          this.emitFile({
            type: 'asset',
            fileName: 'llms.txt',
            source: seo.llmsTxt,
          });
        },
      },
    ],
    base: env.VITE_BASE_PATH || './',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    optimizeDeps: {
      exclude: ['@duckdb/duckdb-wasm', '@huggingface/transformers'],
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (!norm.includes('/node_modules/')) return undefined;
            if (
              norm.includes('/node_modules/react/') ||
              norm.includes('/node_modules/react-dom/') ||
              norm.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (norm.includes('/node_modules/dexie/')) {
              return 'storage-vendor';
            }
            if (
              norm.includes('/node_modules/@duckdb/') ||
              norm.includes('/node_modules/apache-arrow/') ||
              norm.includes('/node_modules/flatbuffers/')
            ) {
              return 'duckdb-vendor';
            }
            if (!isLearner && norm.includes('/node_modules/docx/')) {
              return 'docx-vendor';
            }
            if (!isLearner && norm.includes('/node_modules/jszip/')) {
              return 'zip-vendor';
            }
            return undefined;
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
    test: {
      environment: 'jsdom',
      globals: true,
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      setupFiles: './src/test/setup.ts',
    },
  };
});
