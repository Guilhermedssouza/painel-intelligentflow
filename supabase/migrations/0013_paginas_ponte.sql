-- Fase 9B — Páginas Ponte. A tabela bridge_pages já existe (0001, RLS ligada, policy de membro).
-- Passa a ser gravada SÓ pelo worker (valida título, cores, pixel, imagem https, limites); o navegador só lê.
-- Nenhuma tabela nova: a regra 8 do CLAUDE.md (RLS + revoke) fica atendida pelo revoke abaixo.

revoke insert, update, delete, truncate on bridge_pages from anon, authenticated;

-- Excluir página solta os links que a usam (update ... where bridge_page_id = ...) e a tela conta links por página.
create index if not exists smart_links_bridge_page_idx on smart_links (bridge_page_id) where bridge_page_id is not null;
