// Roda DENTRO da página do produto (chrome.scripting.executeScript, só quando o dono clica no ícone). Só lê: não clica,
// não muda nada, não lê cookie. A função é serializada pelo Chrome, então não pode usar nada de fora dela.
// Seletores da descoberta de 26/10/2026 (claude/EXTENSAO-DESCOBERTA.md). A validação é do core (`ofertaDaPaginaMl`).

import type { PaginaMl } from '@intelligentflow/core';

export function lerPaginaMl(): PaginaMl {
  const caixa = document.querySelector<HTMLElement>('#price');
  const precos = caixa
    ? Array.from(caixa.querySelectorAll('.andes-money-amount'))
        .map((e) => e.getAttribute('aria-label') ?? '')
        .filter((t) => t.length > 0)
        .slice(0, 10)
    : [];
  const titulo = document.querySelector('h1.ui-pdp-title')?.textContent ?? document.querySelector('h1')?.textContent ?? '';
  return {
    url: location.href,
    titulo: titulo.slice(0, 400),
    imagem: (document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '').slice(0, 500),
    precos,
    textoPreco: (caixa?.innerText ?? '').slice(0, 600),
    metaPreco: document.querySelector('meta[itemprop="price"]')?.getAttribute('content') ?? null,
  };
}
