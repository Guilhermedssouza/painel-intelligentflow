import { montarSuporte } from '@intelligentflow/core';

// Número de suporte: VITE_SUPORTE_WHATSAPP (se existir e for válido) ou o número da empresa.
export const SUPORTE = montarSuporte(import.meta.env.VITE_SUPORTE_WHATSAPP);
