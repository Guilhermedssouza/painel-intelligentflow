-- Fase 9A — Links Inteligentes (redirecionador). As tabelas smart_links e link_clicks já existem (0001, RLS ligada).
-- smart_links passa a ser gravada SÓ pelo worker (valida slug, allowlist de destino, limites); o navegador só lê,
-- pela policy de membro. link_clicks já teve a escrita revogada na 0002; aqui só entra o índice das consultas da tela.
-- Nenhuma tabela nova: a regra 8 do CLAUDE.md (RLS + revoke) fica atendida pelo revoke abaixo.

revoke insert, update, delete, truncate on smart_links from anon, authenticated;
revoke truncate on link_clicks from anon, authenticated;

create index if not exists link_clicks_link_clicked_idx on link_clicks (link_id, clicked_at desc);
