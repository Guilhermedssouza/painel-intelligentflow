# Referência — fluxo n8n antigo (NÃO executar)

Lógica já resolvida no fluxo `01-promocoes-afiliados` (n8n), para portar para TypeScript:

| Arquivo | Portar para |
|---|---|
| `n8n/gerar-assinatura-aliexpress.code.js` | `apps/worker/src/marketplaces/aliexpress.ts` (gateway api-sg, HMAC-SHA256) |
| `n8n/separar-produtos-aliexpress.code.js` | normalização AliExpress → `Offer` |
| `n8n/filtrar-produtos.code.js` | `packages/core/filters` |
| `n8n/montar-mensagem.code.js` | `packages/core/template` (template "Padrão IntelligentFlow") |
| `n8n/montar-html-do-card.code.js` + `imagem/card.template.html` | render do card no worker (Playwright) |
| `imagem/card-exemplo.png` | como o card deve ficar |

Verificado em 05/10/2026: nenhum segredo real nos arquivos (só o placeholder do Bitly).
