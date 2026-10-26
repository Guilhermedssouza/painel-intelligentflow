import { BookOpen, Plus, Users } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { useConsulta } from '@/lib/useConsulta';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';
import { carregarGrupos } from './grupos/dados';
import { CartaoGrupo } from './grupos/CartaoGrupo';
import { FormGrupo } from './grupos/FormGrupo';
import { GuiaFiltros } from './grupos/GuiaFiltros';
import { Mensagem } from './marketplaces/Mensagem';
import type { Aviso } from './marketplaces/tipos';
import type { LinhaGrupo } from '@intelligentflow/core';

export function Grupos() {
  const [versao, setVersao] = useState(0);
  const { dados, carregando, erro } = useConsulta(carregarGrupos, [versao]);
  const recarregar = useCallback(async () => setVersao((v) => v + 1), []);
  const [form, setForm] = useState<{ grupo?: LinhaGrupo; chave: number } | null>(null);
  const [guia, setGuia] = useState(false);
  const [excluindo, setExcluindo] = useState<LinhaGrupo | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);

  async function acao(id: string, caminho: string, corpo?: unknown, metodo: 'POST' | 'DELETE' = 'POST') {
    setOcupado(id);
    setAviso(null);
    const r = await chamarWorker(caminho, corpo, metodo);
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    await recarregar();
    return r.ok;
  }

  return (
    <>
      <PageHeader ajuda="grupos"
        titulo="Grupos de Disparo"
        subtitulo="Configure regras de disparo, limites diários, automações e comissões."
        acoes={
          <>
            <Button variant="outline" onClick={() => setGuia(true)}>
              <BookOpen /> Guia de Filtros
            </Button>
            <Button variant="brand" onClick={() => setForm({ chave: Date.now() })} disabled={workerNaoConfigurado || !dados}>
              <Plus /> Novo grupo
            </Button>
          </>
        }
      />
      {workerNaoConfigurado && <p className="mb-4 text-sm text-destructive">O endereço do worker (VITE_WORKER_URL) não está configurado: não dá para salvar grupos.</p>}
      {erro && <p className="mb-4 text-sm text-destructive">Não consegui carregar os grupos: {erro}</p>}
      <div className="mb-4">
        <Mensagem aviso={aviso} />
      </div>

      {dados && dados.grupos.length === 0 && (
        <EmptyState
          icone={Users}
          titulo="Nenhum grupo criado ainda"
          acao={
            <Button variant="brand" onClick={() => setForm({ chave: Date.now() })} disabled={workerNaoConfigurado}>
              Criar o primeiro grupo
            </Button>
          }
        />
      )}
      {!dados && carregando && <p className="text-sm text-muted-foreground">Carregando…</p>}

      {dados && dados.grupos.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {dados.grupos.map((g) => (
            <CartaoGrupo
              key={g.id}
              grupo={g}
              dados={dados}
              ocupado={ocupado === g.id}
              aoEditar={() => setForm({ grupo: g, chave: Date.now() })}
              aoDuplicar={() => void acao(g.id, `/groups/${g.id}/duplicate`)}
              aoExcluir={() => setExcluindo(g)}
              aoAlternarAtivo={(v) => void acao(g.id, `/groups/${g.id}/active`, { active: v })}
            />
          ))}
        </div>
      )}

      {dados && form && (
        <FormGrupo
          key={form.chave}
          aberto
          aoFechar={() => setForm(null)}
          grupo={form.grupo}
          dados={dados}
          recarregar={recarregar}
          aoSalvar={() => {
            setForm(null);
            void recarregar();
          }}
        />
      )}
      <GuiaFiltros aberto={guia} aoFechar={() => setGuia(false)} />
      <Confirmar
        aberto={!!excluindo}
        titulo="Excluir grupo?"
        texto={
          <>
            O grupo <strong>{excluindo?.name}</strong> e a fila dele serão apagados. O histórico de envios é mantido. Isso não pode ser desfeito.
          </>
        }
        ocupado={!!excluindo && ocupado === excluindo.id}
        aoCancelar={() => setExcluindo(null)}
        aoConfirmar={async () => {
          if (excluindo && (await acao(excluindo.id, `/groups/${excluindo.id}`, undefined, 'DELETE'))) setExcluindo(null);
        }}
      />
    </>
  );
}
