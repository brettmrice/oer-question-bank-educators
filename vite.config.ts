import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

function extractOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl.trim()).origin;
  } catch {
    return null;
  }
}

function buildProductionCsp(): string {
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
    process.env.VITE_DATA_BASE_URL,
    process.env.VITE_OAUTH_RELAY_URL,
    process.env.VITE_LEARNER_API_URL,
  ]) {
    const origin = extractOrigin(envUrl);
    if (origin) connectOrigins.add(origin);
  }

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://giscus.app",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://giscus.app",
    "img-src 'self' data: blob: https://avatars.githubusercontent.com https://*.githubusercontent.com",
    "font-src 'self' data:",
    'frame-src https://giscus.app',
    `connect-src ${Array.from(connectOrigins).join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export default defineConfig(({ mode }) => {
  const isLearner = mode === 'learner' || process.env.VITE_APP_MODE === 'learner';
  const pageTitle = isLearner ? 'OER QB | Learners' : 'OER QB | Educators';

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'html-title-and-csp-by-mode',
        transformIndexHtml(html, ctx) {
          let nextHtml = html.replace(/<title>.*?<\/title>/, `<title>${pageTitle}</title>`);
          if (!ctx.server) {
            const cspMeta = `    <meta http-equiv="Content-Security-Policy" content="${buildProductionCsp()}" />\n`;
            nextHtml = nextHtml.replace('</head>', `${cspMeta}  </head>`);
          }
          return nextHtml;
        },
      },
    ],
    base: process.env.VITE_BASE_PATH || './',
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
            if (norm.includes('/node_modules/docx/')) {
              return 'docx-vendor';
            }
            if (norm.includes('/node_modules/jszip/')) {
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
      setupFiles: './src/test/setup.ts',
    },
  };
});
