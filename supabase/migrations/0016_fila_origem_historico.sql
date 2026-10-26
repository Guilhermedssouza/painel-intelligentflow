-- Fase 5C: origem do envio no Histórico. O dispatch guarda uma cópia de queue_items.source, porque "Limpar enviados"
-- apaga o item (queue_item_id vira null) e a origem se perderia. A ordem manual da fila usa queue_items.position (0001).
-- dispatches já tem RLS e escrita revogada do navegador (0002); nada novo a revogar.

alter table dispatches
  add column if not exists source text check (source in ('automacao','busca_manual','disparo_manual','extensao'));

-- Envios antigos: copia a origem do item que ainda existe (os de item já apagado ficam sem origem, "—" na tela).
update dispatches d
   set source = q.source
  from queue_items q
 where d.queue_item_id = q.id
   and d.source is null;

create index if not exists dispatches_conta_origem on dispatches (account_id, source, created_at desc);
