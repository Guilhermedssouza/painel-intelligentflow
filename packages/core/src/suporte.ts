// Suporte via WhatsApp: monta o link wa.me do card do rodapé da barra lateral.
// O número vem de VITE_SUPORTE_WHATSAPP; sem ele, usa o número da empresa (contato público, definido pelo dono em 20/10/2026).

/** Número de suporte da IntelligentFlow (DDI 55 + DDD 24 + número). Contato público. */
export const SUPORTE_WHATSAPP_PADRAO = '5524999512371';

export const MENSAGEM_SUPORTE = 'Olá, preciso de suporte com o IntelligentFlow.';

/**
 * Deixa só dígitos e garante o DDI 55. Aceita "24 99951-2371", "(24) 99951-2371", "+55 24 99951-2371".
 * Devolve null se não parecer um telefone brasileiro (10 ou 11 dígitos, com ou sem 55).
 */
export function normalizarNumeroSuporte(bruto: string | null | undefined): string | null {
  const digitos = (bruto ?? '').replace(/\D/g, '');
  if (!digitos) return null;
  const semDdi = digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos;
  if (semDdi.length !== 10 && semDdi.length !== 11) return null;
  return `55${semDdi}`;
}

/** "(24) 99951-2371" para mostrar na tela. */
export function formatarNumeroSuporte(normalizado: string): string {
  const d = normalizado.startsWith('55') ? normalizado.slice(2) : normalizado;
  const ddd = d.slice(0, 2);
  const resto = d.slice(2);
  const corte = resto.length === 9 ? 5 : 4;
  return `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

export interface SuporteWhatsApp {
  numero: string;
  numeroFormatado: string;
  link: string;
}

/** Número inválido na configuração cai no padrão (o card nunca fica quebrado). */
export function montarSuporte(configurado?: string | null, mensagem: string = MENSAGEM_SUPORTE): SuporteWhatsApp {
  const numero = normalizarNumeroSuporte(configurado) ?? SUPORTE_WHATSAPP_PADRAO;
  return {
    numero,
    numeroFormatado: formatarNumeroSuporte(numero),
    link: `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`,
  };
}
