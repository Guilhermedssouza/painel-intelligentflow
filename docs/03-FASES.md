# Fases de construção — Painel IntelligentFlow

Regra: só passa para a próxima fase quando **todos** os critérios de aceite da atual forem verificados de verdade (não "deve funcionar"). Marque `[x]` com a data.

A ordem foi pensada para ter algo **postando de verdade** o quanto antes (fase 3), e deixar o que depende de scraping frágil e de recurso Premium para o fim.

---

## Fase 0 — Fundação (repo, banco, login, layout)
- [x] Monorepo (pnpm workspaces): `apps/web`, `apps/worker`, `packages/core`, `supabase/`. (06/10/2026)
- [x] Rodar `supabase/migrations/0001_schema.sql` num projeto Supabase novo. (feito pelo Guilherme antes de 06/10/2026: 26 tabelas, RLS, 5 planos, trigger `on_auth_user_created`; `revoke all on marketplace_status from anon` aplicado no banco e copiado para o arquivo em 06/10/2026)
- [x] Painel: login, cadastro, recuperar senha (+ tela "Criar nova senha" do link do email, + link mágico opcional); layout com barra lateral completa (19 itens na ordem da especificação, cadeado nos itens de plano superior conforme `plans.features`), topo com tema escuro/claro e menu do usuário, identidade IntelligentFlow. (06/10/2026)
- [x] Todas as telas existem como página com título, subtítulo e estado vazio (19 do menu + Extensão + Planos + 404). (06/10/2026)
- [ ] Conta do Guilherme com `plan_id = 'owner'` — **ação do Guilherme** no SQL Editor (ver "Registro da Fase 0").
- [ ] Deploy do painel no Netlify — **ação do Guilherme** (`netlify.toml` pronto).
- [ ] Worker "hello" no Docker da VPS com HTTPS — **ação do Guilherme** (`deploy/vps/` pronto: worker + Caddy com Let's Encrypt).

Aceite:
- [ ] Cadastro cria conta + instância `if-xxxxxxxx` (trigger). — depende do Supabase real; testar após o deploy.
- [ ] Usuário A não vê nada da conta do usuário B (testar com 2 contas).
- [ ] Todas as rotas do menu abrem sem erro, em celular e desktop. — verificado em 06/10/2026 com Playwright (390×844 e 1366×800, planos Teste e Dono, Supabase simulado): 22 rotas autenticadas + 4 públicas, sem erro de JS e sem rolagem horizontal. Falta repetir no Netlify com o Supabase real.
- [ ] Worker responde `GET /health` via HTTPS na VPS. — `GET /health` testado local (Vitest + container Docker); falta a VPS.

### Registro da Fase 0 (decisões e pendências)
- **Versões**: React 19, Vite 8, Tailwind 4 (tokens em CSS variables em `apps/web/src/index.css`), React Router 7, supabase-js 2, TypeScript 5.9, pnpm 10, Node 22 (mínimo 20).
- **shadcn/ui**: componentes copiados no padrão shadcn (`apps/web/src/components/ui`, `components.json` pronto para `pnpm dlx shadcn add …`).
- **Fontes** Inter e JetBrains Mono empacotadas via `@fontsource-variable` (sem Google Fonts, sem depender de CDN).
- **Worker**: `node:http` puro na Fase 0 (só `/health`). A escolha de framework HTTP fica para a Fase 2, quando entram os webhooks. Build com `tsup`, que já empacota `packages/core` junto.
- **HTTPS na VPS**: Caddy no mesmo `docker-compose` (`deploy/vps/`). Se a VPS já tiver algo nas portas 80/443 (ex.: Traefik do n8n), não subir o Caddy e plugar o worker no proxy existente.
- **Tela de telas sem função ainda**: cada uma mostra uma faixa "Esta tela ganha função na Fase N". Botões de ação ficam desabilitados até a fase deles.
- **Textos que a especificação não dava** (escritos por nós, revisar se quiser): subtítulos de Dashboard, Canais, Produtos, Configurações, Extensão e Planos; estados vazios de Produção, Disparar, Transmissão, Visão Business, Links, Páginas Ponte, Meta Ads, Campanhas, Monitoramento e Avisos.
- **Achado de segurança no schema — corrigido em 06/10/2026 pela migration `0002_fecha_escrita_navegador.sql`** (aplicada no banco pelo Guilherme; o arquivo no repo é cópia fiel). Antes, a policy `dono_update_accounts` deixava qualquer membro alterar qualquer coluna de `accounts` (inclusive `plan_id` e `trial_ends_at`, ou seja, se promover a `owner`), e as policies genéricas `for all` deixavam o navegador escrever em `ai_usage`, `alerts`, `dispatches`, `channel_whatsapp`, `group_member_events` e `meta_ad_spend`. Agora:
  - `accounts`: o navegador só altera `name` e `timezone`; sem insert/delete.
  - `ai_usage`, `dispatches`, `channel_whatsapp`, `group_member_events`, `meta_ad_spend`, `alerts`: só leitura para o navegador (policy `leitura_<tabela>`). Exceção: `alerts.resolved_at` pode ser atualizado (policy `resolver_alerts`).
  - `plans`, `account_members`, `link_clicks`, `group_daily_stats`: sem insert/update/delete pelo navegador.
  - **Regra daqui em diante**: escrita nessas tabelas só pelo worker ou por Edge Function com `service_role`. Nenhuma tela pode escrever nelas direto pelo supabase-js.
  - Conferido no código em 06/10/2026: o painel só escreve em `profiles` (Configurações → Perfil), que continua liberado. Nada a corrigir.

## Fase 1 — Núcleo puro (`packages/core`) com testes
- Tipos (`Offer`, filtros, grupo).
- Filtros: desconto mín./máx., preço, vendas, nota, avaliações, keywords (palavra inteira, sem acento, sem caixa), dedupe.
- Motor de template: variantes `---`, todas as variáveis, linhas `_line`, `{preco_completo}`, saída WhatsApp e Telegram (HTML com escape), limite de 1024.
- Os 7 templates prontos (6 do concorrente adaptados + "Padrão IntelligentFlow" do `PADRAO-MARCA.md`).

Aceite:
- [ ] Vitest cobrindo: "gel" não bloqueia "geladeira"; desconto 85% descartado; preço sem "R$ R$"; título com `<` não quebra HTML do Telegram; `_line` vazia não deixa linha em branco dupla.
- [ ] Mesma semente → mesma variante no preview e no envio.

## Fase 2 — Canais
- WhatsApp: Evolution API no Docker da VPS; telas QR Code e Código por número; Atualizar grupos; adicionar por link de convite; Recriar instância; webhook de conexão.
- Telegram: conectar token (getMe), webhook, descoberta de grupos/canais por `my_chat_member`, adicionar por @canal/chat_id.
- Dashboard: card de status da instância.

Aceite:
- [ ] Conectou o número de disparo pelo QR e os grupos aparecem.
- [ ] Bot conectado e o grupo "Ofertas e Promoções BR" aparece sozinho.
- [ ] Mensagem de teste enviada para 1 grupo WA e 1 grupo TG pela tela.

## Fase 3 — Primeira loja ponta a ponta: AliExpress + Shopee (APIs oficiais)
- Tela Marketplaces completa (todos os cards e modais, "Testar e Salvar", criptografia AES-256-GCM via Edge Function `save-credential`).
- Adaptador AliExpress (portar do n8n) e Shopee.
- Tela Grupos completa (painel lateral inteiro, Guia de Regras, preview WA/TG).
- Tela Produtos (busca manual + fila) e Histórico.
- Envio manual da fila ("Enviar agora").

Aceite:
- [ ] Credencial salva aparece como "Conectado"; credencial errada mostra o erro exato e não salva.
- [ ] Busca manual traz produtos reais filtrados pelo grupo.
- [ ] Um produto real sai no grupo do Telegram e do WhatsApp com link de afiliado que funciona (clicar e conferir a tag).

## Fase 4 — Automações e agendador
- pg-boss; ciclos por automação (Mix com sorteio de loja e por loja); intervalo; janela BRT; horários do grupo; máx./dia; anti-ban (intervalo aleatório entre destinos, teto por hora, pausa após 3 falhas).
- Tela Automações completa; cards Frescos / Buscados hoje / Último disparo.
- Dashboard com números reais e gráfico de 7 dias.
- Avisos (todas as regras de alerta).

Aceite:
- [ ] Rodou 48 h seguidas sem intervenção, respeitando janela e máx./dia.
- [ ] Nenhum produto repetido no mesmo grupo dentro de `dedupe_days`.
- [ ] Desligar o WhatsApp gera aviso crítico em até 5 min.

## Fase 5 — Produção, Disparar, Convite automático, card de imagem
- Produção (fila renderizada por grupo, aprovar/pular/editar/reordenar, "exigir aprovação").
- Disparar por URL (AliExpress, Shopee primeiro; depois as outras conforme adaptadores).
- Convite automático completo.
- Card IntelligentFlow (Playwright) como opção de imagem no grupo.

Aceite:
- [ ] Item editado na Produção sai exatamente como no preview.
- [ ] Convite sai nos horários marcados, com o link certo de cada grupo.

## Fase 6 — Lojas via Awin (KaBuM, Nike, Adidas)
- Ingestão do feed, índice local, busca por desconto/categoria/keyword, link de afiliado Awin.

Aceite:
- [ ] Oferta real de KaBuM postada com link rastreado (conferir no painel Awin).

## Fase 7 — Lojas frágeis: Amazon e Mercado Livre
- Antes de codar: sessão de descoberta com a conta real (DevTools) e registro em `docs/` de como a página de ofertas e o gerador de link funcionam hoje.
- Amazon: Ofertas do Dia por categoria + SiteStripe.
- ML: ofertas relâmpago / do dia por categoria e subcategoria (até 3×5, alternando) + link meli.la via cookie.
- Teste diário das credenciais; aviso de cookie expirado.
- Extensão do Chrome (Amazon e ML) + página Extensão.

Aceite:
- [ ] 7 dias rodando com ML e Amazon; taxa de falha registrada no Histórico.
- [ ] Cookie expirado detectado e avisado no mesmo dia.

## Fase 8 — Recursos "Profissional": Transmissão, Monitoramento, IA
- Transmissão (agora / agendada, todos ou selecionados).
- Monitoramento (webhook de participantes, estatística diária, evasão, retenção D7/D30, gráfico).
- IA de títulos/copies (Claude API) com fallback para o template e contador mensal.

## Fase 9 — Recursos "Premium": Links, Páginas Ponte, Meta Ads, Campanhas, Visão Business
- Redirecionador no worker (`go.intelligentflow.app.br/{slug}`), rotação "enche e passa", UTM, cliques.
- Páginas ponte com editor simples e pixel.
- Meta Ads (OAuth, importação diária de gasto).
- Campanhas e Visão Business (custo por entrada = gasto ÷ entradas monitoradas no período). Deixar claro na tela que a atribuição é aproximada.

## Fase 10 — Venda: planos, limites e cobrança
- Limites por plano aplicados no banco (trigger/função) e na interface (cadeados, "x / y").
- Tela Planos (mensal/anual), teste de 7 dias, cobrança (Mercado Pago ou Stripe — decidir aqui), webhooks de pagamento, bloqueio ao vencer.
- Termos de uso e política de privacidade (LGPD).

## Fase 11 — Experimentais: Temu e Shein
Só se houver demanda. O concorrente mantém as duas "em manutenção".
