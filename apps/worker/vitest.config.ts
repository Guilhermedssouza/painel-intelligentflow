import { defineConfig } from 'vitest/config';

// setup-guarda: qualquer log.erro de avisos/agendador durante um teste falha o teste (ver test/guardaErros.ts).
export default defineConfig({ test: { setupFiles: ['./test/setup-guarda.ts'] } });
