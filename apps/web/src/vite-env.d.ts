/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Nome antigo, aceito como alternativa a VITE_SUPABASE_PUBLISHABLE_KEY. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_WORKER_URL?: string;
  /** Número de suporte no WhatsApp (DDI 55 + DDD + número). Opcional: sem ele vale o número da empresa. */
  readonly VITE_SUPORTE_WHATSAPP?: string;
}
