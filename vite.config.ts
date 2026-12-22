import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const isLearner = mode === 'learner' || process.env.VITE_APP_MODE === 'learner';
  const pageTitle = isLearner ? 'OER QB | Learners' : 'OER QB | Educators';

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'html-title-by-mode',
        transformIndexHtml(html) {
          return html.replace(/<title>.*?<\/title>/, `<title>${pageTitle}</title>`);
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
