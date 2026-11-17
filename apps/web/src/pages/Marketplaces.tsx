import { marketplaceAtivo, MARKETPLACES, type MarketplaceInfo, type MarketplaceStatus } from '@intelligentflow/core';
import { Loader2, RefreshCw, Search, ShieldCheck, Unplug } from 'lucide-react';
import { useCallback, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { formatarDataHora } from '@/lib/datas';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { cn } from '@/lib/utils';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';
import { Mensagem } from './marketplaces/Mensagem';
import { ModalBusca } from './marketplaces/ModalBusca';
import { ModalCredencial } from './marketplaces/ModalCredencial';
import type { Aviso, StatusLoja } from './marketplaces/tipos';

const ROTULO_STATUS: Record<MarketplaceStatus, { texto: string; variante: 'secondary' | 'success' | 'destructive' | 'warning' }> = {
  nao_configurado: { texto: 'NÃO CONFIGURADO', variante: 'secondary' },
  conectado: { texto: 'CONECTADO', variante: 'success' },
  erro: { texto: 'ERRO', variante: 'destructive' },
  manutencao: { texto: 'EM MANUTENÇÃO', variante: 'warning' },
};

async function carregarStatus(): Promise<Record<string, StatusLoja>> {
  // A view marketplace_status nunca expõe os campos cifrados.
  const { data, error } = await supabase
    .from('marketplace_status')
    .select('marketplace, public_fields, status, last_test_at, last_test_ok, last_error, updated_at, configured');
  if (error) throw new Error(error.message);
  return Object.fromEntries(((data ?? []) as StatusLoja[]).map((l) => [l.marketplace, l]));
}

function CartaoLoja({ loja, status, recarregar }: { loja: MarketplaceInfo; status: StatusLoja | undefined; recarregar: () => void }) {
  const [modal, setModal] = useState<'credencial' | 'busca' | null>(null);
  const [ocupado, setOcupado] = useState<'retest' | 'desconectar' | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const fechar = useCallback(() => setModal(null), []);

  const st = status?.configured ? status.status : 'nao_configurado';
  const rotulo = ROTULO_STATUS[st];
  const conectada = !!status?.configured;
  const ativa = marketplaceAtivo(loja);

  async function testarDeNovo() {
    setOcupado('retest');
    setAviso(null);
    const r = await chamarWorker<{ mensagem: string }>(`/credentials/${loja.id}/retest`);
    setOcupado(null);
    setAviso(r.ok ? { tipo: 'ok', texto: r.mensagem } : { tipo: 'erro', texto: r.erro });
    recarregar();
  }

  async function desconectar() {
    if (!window.confirm(`Desconectar ${loja.nome}? A credencial será apagada e a loja para de buscar ofertas.`)) return;
    setOcupado('desconectar');
    setAviso(null);
    const r = await chamarWorker(`/credentials/${loja.id}`, undefined, 'DELETE');
    setOcupado(null);
    if (!r.ok) setAviso({ tipo: 'erro', texto: r.erro });
    recarregar();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle>{loja.nome}</CardTitle>
          <div className="flex flex-wrap justify-end gap-1">
            {loja.experimental && <Badge variant="warning">Experimental</Badge>}
            <Badge variant={rotulo.variante}>{rotulo.texto}</Badge>
          </div>
        </div>
        <CardDescription>{loja.credencial}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-xs text-muted-foreground">
        <p className="flex items-center gap-1.5">
          <ShieldCheck className="size-3.5" /> Criptografado com AES-256-GCM
        </p>
        {conectada && (
          <p>
            Último teste: {formatarDataHora(status?.last_test_at)} {status?.last_test_ok === false ? '(falhou)' : status?.last_test_ok ? '(ok)' : ''}
          </p>
        )}
        {conectada && status?.last_test_ok === false && status.last_error && <p className="text-destructive">{status.last_error}</p>}
        {conectada && status?.public_fields?.tracking_id && (
          <p>
            Tracking ID: <span className="font-mono text-foreground">{status.public_fields.tracking_id}</span>
          </p>
        )}
        {loja.avisoCartao && <p className="rounded-md border bg-muted p-2 text-foreground/80">{loja.avisoCartao}</p>}
        {!ativa && <p>Disponível na Fase {loja.fase}</p>}
        <Mensagem aviso={aviso} />
      </CardContent>
      <CardFooter className="mt-auto flex-col gap-2">
        <Button variant="outline" className="w-full" onClick={() => setModal('credencial')} disabled={workerNaoConfigurado && ativa}>
          Configurar marketplace
        </Button>
        {conectada && ativa && (
          <div className="flex w-full flex-wrap gap-2 [&>button]:flex-1 [&>button]:basis-[8.5rem]">
            <Button variant="secondary" size="sm" onClick={testarDeNovo} disabled={!!ocupado}>
              {ocupado === 'retest' ? <Loader2 className="animate-spin" /> : <RefreshCw />} Testar de novo
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setModal('busca')} disabled={!!ocupado}>
              <Search /> Testar busca
            </Button>
            <Button variant="ghost" size="sm" onClick={desconectar} disabled={!!ocupado}>
              {ocupado === 'desconectar' ? <Loader2 className="animate-spin" /> : <Unplug />} Desconectar
            </Button>
          </div>
        )}
      </CardFooter>
      <ModalCredencial loja={loja} status={status} aberto={modal === 'credencial'} aoFechar={fechar} aoSalvar={recarregar} />
      {conectada && ativa && <ModalBusca loja={loja} aberto={modal === 'busca'} aoFechar={fechar} />}
    </Card>
  );
}

/** Loja sem adaptador: aparece só para informar. Não tem botão de configurar nem teste, para ninguém achar que funciona. */
function CartaoEmBreve({ loja }: { loja: MarketplaceInfo }) {
  return (
    <Card className="opacity-80">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle>{loja.nome}</CardTitle>
          <Badge variant="secondary">NÃO DISPONÍVEL</Badge>
        </div>
        <CardDescription>Ainda não funciona no IntelligentFlow.</CardDescription>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">
        <p>Você não precisa configurar nada aqui. Quando esta loja estiver pronta, ela passa para a aba Disponíveis e entra no seu plano sem custo extra.</p>
      </CardContent>
    </Card>
  );
}

export function Marketplaces() {
  const [versao, setVersao] = useState(0);
  const [aba, setAba] = useState<'disponiveis' | 'embreve'>('disponiveis');
  const { dados } = useConsulta(carregarStatus, [versao]);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const disponiveis = MARKETPLACES.filter(marketplaceAtivo);
  const emBreve = MARKETPLACES.filter((m) => !marketplaceAtivo(m));
  const conectados = disponiveis.filter((m) => dados?.[m.id]?.configured && dados[m.id]?.status === 'conectado').length;

  return (
    <>
      <PageHeader ajuda="marketplaces"
        titulo="Marketplaces"
        subtitulo={
          <>
            Configure suas credenciais de afiliado.{' '}
            <span className="font-medium text-foreground">
              {conectados} de {disponiveis.length} conectados
            </span>
          </>
        }
      />
      {workerNaoConfigurado && (
        <p className="mb-4 text-sm text-destructive">O painel está sem o endereço do worker (VITE_WORKER_URL). Configure no Netlify.</p>
      )}
      <div className="mb-4 flex w-fit gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist">
        {(
          [
            ['disponiveis', `Disponíveis (${disponiveis.length})`],
            ['embreve', `Em breve (${emBreve.length})`],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            role="tab"
            aria-selected={aba === id}
            className={cn('rounded-md px-3 py-1.5', aba === id && 'bg-card font-medium shadow-sm')}
            onClick={() => setAba(id)}
          >
            {rotulo}
          </button>
        ))}
      </div>
      {aba === 'embreve' && (
        <p className="mb-4 text-sm text-muted-foreground">
          Estas lojas ainda não funcionam. Elas ficam aqui só para você saber o que vem pela frente: nada nelas pode ser configurado ou usado por enquanto.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {aba === 'disponiveis'
          ? disponiveis.map((m) => <CartaoLoja key={m.id} loja={m} status={dados?.[m.id]} recarregar={recarregar} />)
          : emBreve.map((m) => <CartaoEmBreve key={m.id} loja={m} />)}
      </div>
    </>
  );
}
