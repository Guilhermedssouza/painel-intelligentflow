import { defineConfig } from 'tsup';

// Empacota o worker num arquivo só, com TODAS as dependências (core, hono, supabase-js).
// Assim a imagem Docker não precisa de node_modules.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  noExternal: [/.*/],
  // Alguns pacotes CommonJS chamam require(); no ESM empacotado ele precisa existir.
  banner: { js: "import { createRequire as __criarRequire } from 'node:module'; const require = __criarRequire(import.meta.url);" },
  clean: true,
  sourcemap: true,
});
