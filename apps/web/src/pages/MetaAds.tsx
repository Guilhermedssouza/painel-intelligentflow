import { Megaphone } from 'lucide-react';
import { Bloqueado } from '@/components/Bloqueado';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function MetaAds() {
  return (
    <>
      <PageHeader ajuda="metaAds"
        titulo="Meta Ads"
        subtitulo="Conecte anúncios e compare o custo do Meta com as entradas reais no grupo."
      />
      <Bloqueado recurso="meta_ads">
        <EmptyState icone={Megaphone} titulo="Nenhuma conta de anúncios conectada" />
      </Bloqueado>
    </>
  );
}
