# Painel IntelligentFlow — Ofertas de afiliado

Painel + worker para buscar ofertas de afiliado (Amazon, Mercado Livre, Shopee, AliExpress, KaBuM, Nike, Adidas, Temu, Shein), filtrar por regras de cada grupo e disparar no WhatsApp e no Telegram.

- `CLAUDE.md` — regras do projeto (o Claude Code lê isto primeiro)
- `docs/01-ESPECIFICACAO-TELAS.md` — todas as telas, campos e textos
- `docs/02-ARQUITETURA.md` — stack, fluxo, integrações, segurança
- `docs/03-FASES.md` — ordem de construção e critérios de aceite
- `docs/PADRAO-MARCA.md` — padrão travado dos posts
- `supabase/migrations/0001_schema.sql` — banco completo (testado: cria conta no cadastro, isola contas por RLS, bloqueia leitura de segredo pelo navegador)
- `referencia/` — código do fluxo n8n antigo, para portar (não executar)

Status: especificação pronta + referência copiada. Código ainda não iniciado (Fase 0).
