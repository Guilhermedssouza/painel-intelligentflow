import { MARKETPLACES, marketplaceAtivo, padroesDeFiltroPorLojas, temLojaComVendas, validarGrupo, TEXTO_EXTRA_LOJA_PLACEHOLDER, type LinhaGrupo, type Marketplace } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { corDaLoja } from '@/components/ChipLoja';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { chamarWorker } from '@/lib/worker';
import type { DadosGrupos } from './dados';
import { estadoInicial, paraCorpo, type EstadoForm } from './estadoForm';
import { GuiaFiltros } from './GuiaFiltros';
import { SecaoFiltros } from './SecaoFiltros';
import { SecaoTemplate } from './SecaoTemplate';
import { SeletorDestinos } from './SeletorDestinos';
import { PreviaRodadas } from './PreviaRodadas';

const LOJAS_FASE_ATIVA = (m: Marketplace) => MARKETPLACES.find((x) => x.id === m)!;

function Secao({ titulo, children }: { titulo?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-b pb-6 last:border-0">
      {titulo && <h3 className="font-semibold">{titulo}</h3>}
      {children}
    </section>
  );
}

/** Painel lateral "Novo grupo de disparo" / "Editar grupo": as 11 seções da especificação, na ordem. */
export function FormGrupo({
  aberto,
  aoFechar,
  grupo,
  dados,
  aoSalvar,
  recarregar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  /** undefined = grupo novo */
  grupo?: LinhaGrupo;
  dados: DadosGrupos;
  aoSalvar: () => void;
  recarregar: () => Promise<void> | void;
}) {
  const [f, setF] = useState<EstadoForm>(() => estadoInicial(grupo, grupo ? (dados.ligacoes[grupo.id] ?? []) : []));
  const [erros, setErros] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [guia, setGuia] = useState(false);
  const [filtrosRecolhidos, setFiltrosRecolhidos] = useState(false);
  const novo = !grupo;

  const set = useCallback((p: Partial<EstadoForm>) => setF((x) => ({ ...x, ...p })), []);
  const destinosAtivos = useMemo(() => new Set(dados.destinos.filter((d) => d.active).map((d) => d.id)), [dados.destinos]);

  function alternarLoja(m: Marketplace) {
    setF((x) => {
      const tem = x.marketplaces.includes(m);
      const marketplaces = tem ? x.marketplaces.filter((y) => y !== m) : [...x.marketplaces, m];
      const extra: Partial<EstadoForm> = { marketplaces };
      // Grupo novo com Shopee ou AliExpress já vem com Vendas mínimas = 20 e Nota mínima 4.0 (editáveis).
      if (!tem && novo && temLojaComVendas(marketplaces) && x.min_sales.trim() === '') {
        const p = padroesDeFiltroPorLojas(marketplaces);
        extra.min_sales = String(p.min_sales);
        if (x.min_rating.trim() === '') extra.min_rating = String(p.min_rating);
      }
      return { ...x, ...extra };
    });
  }

  function alternarDestino(id: string) {
    setF((x) => ({ ...x, destination_ids: x.destination_ids.includes(id) ? x.destination_ids.filter((d) => d !== id) : [...x.destination_ids, id] }));
  }

  async function salvar() {
    const corpo = paraCorpo(f);
    // Valida aqui só para avisar rápido; o worker valida de novo (é ele que vale).
    const v = validarGrupo(corpo, { marketplacesConectados: dados.lojasConectadas, destinosAtivos, marketplacesAtuais: grupo?.marketplaces ?? [] });
    if (!v.ok) return setErros(v.erros);
    setErros([]);
    setSalvando(true);
    const r = await chamarWorker<{ grupo: LinhaGrupo }>(grupo ? `/groups/${grupo.id}` : '/groups', corpo);
    setSalvando(false);
    if (!r.ok) return setErros([r.erro]);
    aoSalvar();
  }

  return (
    <Sheet
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={novo ? 'Novo grupo de disparo' : 'Editar grupo'}
      subtitulo="Configure marketplaces, filtros, template e horários de disparo."
      rodape={
        <div className="space-y-2">
          {erros.length > 0 && (
            <ul className="space-y-0.5 text-sm text-destructive" role="alert">
              {erros.map((e) => (
                <li key={e}>• {e}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button variant="brand" onClick={salvar} disabled={salvando}>
              {salvando && <Loader2 className="animate-spin" />} {novo ? 'Criar grupo' : 'Salvar alterações'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* 1. Nome */}
        <Secao>
          <div className="space-y-1.5">
            <Label htmlFor="nome-grupo">Nome do grupo*</Label>
            <Input id="nome-grupo" placeholder="ex: Eletrônicos com 30%+ OFF" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} />
          </div>
        </Secao>

        {/* 2. Marketplaces */}
        <Secao titulo="Marketplaces">
          <div className="grid gap-2 sm:grid-cols-2">
            {MARKETPLACES.filter((m) => marketplaceAtivo(m) || f.marketplaces.includes(m.id)).map((m) => {
              const conectada = dados.lojasConectadas.includes(m.id);
              const ligada = f.marketplaces.includes(m.id);
              return (
                <div key={m.id}>
                  <button
                    type="button"
                    aria-pressed={ligada}
                    disabled={!conectada && !ligada}
                    onClick={() => alternarLoja(m.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed',
                      ligada ? 'border-transparent font-medium text-white' : 'bg-card',
                      !conectada && !ligada && 'opacity-60',
                    )}
                    style={ligada ? { backgroundColor: corDaLoja(m.id) } : undefined}
                  >
                    <span>{LOJAS_FASE_ATIVA(m.id).nome}</span>
                    <span className="text-xs">{ligada ? (conectada ? 'Ligado' : 'Ligado · desconectada') : conectada ? 'Desligado' : ''}</span>
                  </button>
                  {!conectada && (
                    <p className="mt-0.5 px-1 text-xs text-muted-foreground">
                      <Link to="/marketplaces" className="underline">
                        conecte em Marketplaces
                      </Link>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </Secao>

        {/* 3. Modo */}
        <Secao titulo="Modo de produtos">
          <div className="grid gap-2 sm:grid-cols-2">
            {([
              ['manual', 'Manual', 'Recebe produtos somente pela extensão / disparo manual'],
              ['automatico', 'Automático', 'Busca ofertas conforme seus filtros'],
            ] as const).map(([valor, rotulo, texto]) => (
              <label key={valor} className={cn('flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2', f.mode === valor && 'border-primary bg-primary/5')}>
                <input type="radio" name="modo" className="mt-1 accent-primary" checked={f.mode === valor} onChange={() => set({ mode: valor })} />
                <span>
                  <span className="block text-sm font-medium">{rotulo}</span>
                  <span className="block text-xs text-muted-foreground">{texto}</span>
                </span>
              </label>
            ))}
          </div>
          {f.mode === 'automatico' && (
            <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="note">
              Intervalo, janela de horário e itens por rodada ficam na tela Automações (uma automação por grupo).
            </p>
          )}
        </Secao>

        {/* 4. Filtros */}
        <Secao>
          <SecaoFiltros f={f} set={set} aoAbrirGuia={() => setGuia(true)} recolhida={filtrosRecolhidos} aoRecolher={setFiltrosRecolhidos} />
        </Secao>

        {/* 5. Volume */}
        <Secao titulo="Volume">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="max-dia">Máx. ofertas/dia</Label>
              <Input id="max-dia" inputMode="numeric" value={f.max_offers_day} onChange={(e) => set({ max_offers_day: e.target.value })} />
              <p className="text-xs text-muted-foreground">O intervalo entre disparos é configurado em Automações.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dedupe">Dias sem repetir o mesmo produto</Label>
              <Input id="dedupe" inputMode="numeric" value={f.dedupe_days} onChange={(e) => set({ dedupe_days: e.target.value })} />
              <p className="text-xs text-muted-foreground">Padrão 7. Vale para a fila e para o que já foi enviado neste grupo.</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Horários específicos do grupo (opcional)</Label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 24 }, (_, h) => {
                const ligada = f.peak_hours.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={ligada}
                    onClick={() => set({ peak_hours: ligada ? f.peak_hours.filter((x) => x !== h) : [...f.peak_hours, h].sort((a, b) => a - b) })}
                    className={cn('w-12 rounded-md border px-2 py-1 text-xs tabular-nums', ligada ? 'border-primary bg-primary/10 font-medium text-primary' : 'hover:bg-secondary')}
                  >
                    {String(h).padStart(2, '0')}h
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">Marcado: o grupo posta nestas horas. Vazio: posta no intervalo da automação.</p>
            <PreviaRodadas grupoId={grupo?.id ?? null} horas={f.peak_hours} />
          </div>
        </Secao>

        {/* 6. Textos adicionais */}
        <Secao titulo="Textos adicionais por loja">
          <p className="text-xs text-muted-foreground">
            Adicione a tag <code className="font-mono">{'{texto_extra}'}</code> no template. O sistema troca pela frase da loja da oferta.
          </p>
          {f.marketplaces.length === 0 ? (
            <p className="text-sm text-muted-foreground">Escolha um marketplace acima para escrever o texto dele.</p>
          ) : (
            f.marketplaces.map((m) => (
              <div key={m} className="space-y-1.5">
                <Label htmlFor={`extra-${m}`}>{LOJAS_FASE_ATIVA(m).nome}</Label>
                <Textarea
                  id={`extra-${m}`}
                  rows={2}
                  placeholder={TEXTO_EXTRA_LOJA_PLACEHOLDER[m] ?? 'Frase que entra no lugar de {texto_extra}'}
                  value={f.extra_texts[m] ?? ''}
                  onChange={(e) => set({ extra_texts: { ...f.extra_texts, [m]: e.target.value } })}
                  maxLength={500}
                />
              </div>
            ))
          )}
        </Secao>

        {/* 7. Template e imagem */}
        <Secao>
          <SecaoTemplate f={f} set={set} />
        </Secao>

        {/* 9 e 10. Destinos */}
        <Secao>
          <SeletorDestinos
            destinos={dados.destinos}
            escolhidos={f.destination_ids}
            aoAlternar={alternarDestino}
            recarregar={recarregar}
            whatsappConectado={dados.whatsappConectado}
            telegramConectado={dados.telegramConectado}
          />
        </Secao>
      </div>
      <GuiaFiltros aberto={guia} aoFechar={() => setGuia(false)} />
    </Sheet>
  );
}
