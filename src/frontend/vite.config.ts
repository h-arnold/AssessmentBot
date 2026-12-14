import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@synthetic': fileURLToPath(
        new URL('../../tests/__mocks__/data/synthetic-analysis', import.meta.url)
      ),
      '@': fileURLToPath(new URL('src', import.meta.url)),
    },
  },
  server: {
    fs: {
      // Allow `?raw` imports from outside the frontend package in specs (e.g.
      // `index.css.spec.ts` reads docs/developer/frontend/*.md). Vitest's module
      // runner derives `fs.allow` from the workspace root, which falls back to
      // the frontend package root (nearest package.json) because the repo uses
      // no workspace marker, so docs/ would otherwise be denied.
      allow: ['../..'],
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['src/**/*.spec.{ts,tsx}'],
    setupFiles: './src/test/setup.ts',
    // Keep happy-dom + Ant Design suites below the default worker fan-out to avoid
    // intermittent App spec timeouts caused by worker contention.
    maxWorkers: 2,
    testTimeout: 15_000,
    // Cache transformed modules on disk so repeated runs skip the transform step.
    // Measured by `vitest doctor` as the only safe win on this suite (~9% faster
    // than the baseline); per-file isolation and test results are unchanged.
    fsModuleCache: true,
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.spec.{ts,tsx}', 'src/test/**'],
      reporter: ['text', 'html', 'json'],
      thresholds: {
        lines: 70,
        functions: 70,
        statements: 70,
        branches: 70,
        'src/services/apiService.ts': { perFile: { lines: 90 } },
        'src/services/api/apiQueue.ts': { perFile: { lines: 90 } },
        'src/services/dataAnalysis/dataAnalysisService.ts': { perFile: { lines: 90 } },
        'src/services/dataAnalysis/analysers/averagingAnalyser.ts': { perFile: { lines: 90 } },
        'src/services/dataAnalysis/classSummaryAnalyser.ts': { perFile: { lines: 90 } },
        'src/services/dataAnalysis/postAnalysis/metadataProjection.ts': { perFile: { lines: 90 } },
        'src/features/auth/AppAuthGate/AppAuthGate.tsx': { perFile: { lines: 90 } },
        'src/features/auth/useAuthorisationStatus.ts': { perFile: { lines: 90 } },
      },
    },
    // HappyDOM environment options
    environmentOptions: {
      happyDOM: {
        width: 1920,
        height: 1080,
      },
    },
    // Enable CSS processing for ?inline imports
    css: true,
  },
});
