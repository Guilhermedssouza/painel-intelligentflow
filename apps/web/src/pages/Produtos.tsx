import { useCallback, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { useConsulta } from '@/lib/useConsulta';
import { BuscaManual } from './produtos/BuscaManual';
import { carregarGruposResumo } from './produtos/dados';
import { Fila } from './produtos/Fila';

export function Produtos() {
  const { dados: grupos, erro } = useConsulta(carregarGruposResumo, []);
  const [versao, setVersao] = useState(0);
  const mudou = useCallback(() => setVersao((v) => v + 1), []);

  return (
    <>
      <PageHeader ajuda="produtos" titulo="Buscar Produtos" subtitulo="Busque ofertas sob demanda e acompanhe a fila de disparo." />
      {erro && <p className="mb-4 text-sm text-destructive">Não consegui carregar os grupos: {erro}</p>}
      <BuscaManual grupos={grupos ?? []} aoTerminar={mudou} />
      <Fila grupos={grupos ?? []} versao={versao} aoMudar={mudou} />
    </>
  );
}
