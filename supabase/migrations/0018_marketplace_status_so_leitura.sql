-- marketplace_status é uma view com o privilégio do dono (0001/0004): o painel lê o status das credenciais sem tocar em
-- marketplace_credentials. O padrão do Supabase dá ALL nas views novas do schema public a anon/authenticated, e a 0001 só
-- revogou do anon. Como a view é atualizável e não tem CHECK OPTION, um usuário logado conseguia, pela API:
--   * inserir linha de status em OUTRA conta (texto falso no painel dela);
--   * mudar o account_id da própria credencial (com o segredo cifrado) para outra conta — a outra conta passaria a gerar
--     links com o ID de afiliado de quem moveu (desvio de comissão);
--   * marcar a própria credencial como "conectada" ou apagá-la sem passar pelo worker.
-- Achado na revisão de 30/10/2026 (advisor "Security Definer View" + checagem dos privilégios). A view volta a ser só leitura.
revoke insert, update, delete, truncate, references, trigger on public.marketplace_status from authenticated, anon, public;
grant select on public.marketplace_status to authenticated;
