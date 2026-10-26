-- Transmissão (tela 10): resultado por destino, hora do fim e status "cancelada".
-- broadcasts passa a ser escrita SÓ pelo worker (criar, cancelar, excluir e o envio): o navegador só lê (policy de membro
-- da 0001 continua valendo para o select). Regra 8 do CLAUDE.md.
-- Número 0012: a 0011 é da Fase 9A (Links Inteligentes), em outro PR. As duas são independentes (aplicar em qualquer ordem).

alter table broadcasts
  add column if not exists results jsonb not null default '[]',  -- [{destination_id, nome, ok, erro?, em}]
  add column if not exists sent_at timestamptz;

alter table broadcasts drop constraint if exists broadcasts_status_check;
alter table broadcasts add constraint broadcasts_status_check
  check (status in ('rascunho', 'agendada', 'enviando', 'concluida', 'falhou', 'cancelada'));

-- O tick do agendador procura as agendadas vencidas de todas as contas.
create index if not exists broadcasts_agendadas on broadcasts (scheduled_at) where status = 'agendada';

revoke insert, update, delete, truncate on broadcasts from anon, authenticated;
