import { defineConfig } from 'tsup';

// Empacota o worker num arquivo só, incluindo o código-fonte de @intelligentflow/core
// (que é exportado como TypeScript e não tem build próprio).
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  noExternal: ['@intelligentflow/core'],
  clean: true,
  sourcemap: true,
});
