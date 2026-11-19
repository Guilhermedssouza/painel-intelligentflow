-- Fase 9B.2 — imagem da Página Ponte enviada pelo painel (o cliente não precisa hospedar nada).
-- Nenhuma tabela nova no schema public. O bucket é PÚBLICO só para leitura: a Ponte, o WhatsApp e o Telegram
-- precisam abrir a imagem sem login. Ninguém escreve pelo navegador: não existe policy de insert/update/delete em
-- storage.objects para anon nem authenticated, então só o worker (service_role) envia e apaga, depois de conferir
-- o tipo real do arquivo e o limite por conta (regra 8 do CLAUDE.md: escrita só pelo worker).
-- Limites repetidos aqui como segunda trava (o worker já confere): 1 MB e só PNG, JPG, WebP (SVG fica de fora de propósito).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bridge-images', 'bridge-images', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
