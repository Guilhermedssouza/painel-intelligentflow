import { AVISO_ESTIMATIVA_CAMPANHA, centavosDeTexto, formatarCentavos, MAX_GRUPOS_CAMPANHA, validarCampanha, type MotivoSemCusto, type PontoCampanha, type ResumoCampanha } from '@intelligentflow/core';
import { BarChart3, Info, Loader2, Pencil, Plus, Target, Trash2, TriangleAlert } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Bloqueado } from '@/components/Bloqueado';
import { Carregando } from '@/components/Carregando';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { diaBrasilia } from '@/lib/datas';
import { useConsulta } from '@/lib/useConsulta';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';

type Totais = Omit<ResumoCampanha, 'serie'>;
interface Opcao {
  id: string;
  name: string | null;
  slug?: string;
}
interface CampanhaLinha {
  id: string;
  name: string;
  smart_link_id: string | null;
  destination_ids: string[];
  starts_on: string;
  ends_on: string;
  resumo: Totais;
  link: Opcao | null;
  grupos: Opcao[];
  grupos_removidos: number;
  truncado: boolean;
  sobreposicoes: number;
}
interface Lista {
  campanhas: CampanhaLinha[];
  links: Opcao[];
  grupos: Opcao[];
}
interface Gasto {
  id: string;
  day: string | null;
  amount_cents: number;
}
interface DetalheDados {
  resumo: ResumoCampanha;
  gastos: Gasto[];
  link: Opcao | null;
  grupos: Opcao[];
  grupos_removidos: number;
  truncado: boolean;
  sobreposicoes: { campanha_id: string; nome: string; grupos: (string | null)[] }[];
  monitoramento_incompleto: { grupo: string | null; desde: string | null }[];
}

const brDia = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const brDiaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const SEM_CUSTO: Record<MotivoSemCusto, string> = { sem_entradas: 'sem entradas no período', sem_gasto: 'sem gasto lançado' };

async function carregar(): Promise<Lista> {
  const r = await chamarWorker<Lista>('/campanhas', undefined, 'GET');
  if (!r.ok) throw new Error(r.erro);
  return r;
}

/** Sempre visível, na lista e no detalhe: o número é estimativa, não atribuição. */
function AvisoEstimativa() {
  return (
    <div data-testid="aviso-estimativa" className="flex items-start gap-3 rounded-xl border border-primary/40 bg-accent p-4">
      <Info className="mt-0.5 size-5 shrink-0 text-accent-foreground" />
      <p className="text-sm">{AVISO_ESTIMATIVA_CAMPANHA}</p>
    </div>
  );
}

function Alerta({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/50 px-3 py-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Numeros({ r }: { r: Totais }) {
  const itens: [string, string, string?][] = [
    ['Gasto', r.gasto_centavos > 0 ? formatarCentavos(r.gasto_centavos) : '—', r.gasto_centavos > 0 ? undefined : 'sem gasto lançado'],
    ['Visitas ao link', r.visitas === null ? '—' : String(r.visitas), r.visitas === null ? 'link excluído' : undefined],
    ['Cliques no botão', r.botao === null ? '—' : String(r.botao), r.botao === null ? 'link excluído' : 'da página ponte'],
    ['Entradas no grupo', String(r.entradas)],
    ['Custo por entrada (estimado)', r.custo_por_entrada_centavos === null ? '—' : formatarCentavos(r.custo_por_entrada_centavos), r.motivo_sem_custo ? SEM_CUSTO[r.motivo_sem_custo] : 'gasto ÷ entradas'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {itens.map(([rotulo, valor, nota], i) => (
        <div key={rotulo} className={`rounded-md bg-secondary px-3 py-2 ${i === itens.length - 1 ? 'col-span-2 sm:col-span-1' : ''}`}>
          <dt className="text-xs text-muted-foreground">{rotulo}</dt>
          <dd className="text-lg font-semibold tabular-nums">{valor}</dd>
          {nota && <dd className="text-xs text-muted-foreground">{nota}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Formulario({ campanha, links, grupos, aoFechar, aoSalvar }: { campanha: CampanhaLinha | null; links: Opcao[]; grupos: Opcao[]; aoFechar: () => void; aoSalvar: () => void }) {
  const hoje = diaBrasilia();
  const [nome, setNome] = useState(campanha?.name ?? '');
  const [linkId, setLinkId] = useState(campanha?.link?.id ?? '');
  const [escolhidos, setEscolhidos] = useState<string[]>(campanha?.grupos.map((g) => g.id) ?? []);
  const [inicio, setInicio] = useState(campanha?.starts_on ?? hoje);
  const [fim, setFim] = useState(campanha?.ends_on ?? hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    const corpo = { name: nome, smart_link_id: linkId, destination_ids: escolhidos, starts_on: inicio, ends_on: fim };
    const v = validarCampanha(corpo);
    if (!v.ok) return setErro(v.erro);
    setErro(null);
    setSalvando(true);
    const r = await chamarWorker(campanha ? `/campanhas/${campanha.id}` : '/campanhas', corpo);
    setSalvando(false);
    if (!r.ok) return setErro(r.erro);
    aoSalvar();
  }

  const alternar = (id: string) => setEscolhidos((e) => (e.includes(id) ? e.filter((x) => x !== id) : [...e, id]));

  return (
    <Dialog aberto aoFechar={aoFechar} titulo={campanha ? 'Editar campanha' : 'Nova campanha'} subtitulo="Junte um link, os grupos que ele divulga e o período do anúncio.">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="cp-nome">Nome</Label>
          <Input id="cp-nome" value={nome} maxLength={80} placeholder="Ex.: Black Friday — Instagram" onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cp-inicio">Primeiro dia</Label>
            <Input id="cp-inicio" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cp-fim">Último dia</Label>
            <Input id="cp-fim" type="date" value={fim} min={inicio} onChange={(e) => setFim(e.target.value)} />
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Os dois dias contam inteiros, da meia-noite às 23h59, no horário de Brasília.</p>
        <div className="space-y-1.5">
          <Label htmlFor="cp-link">Link inteligente</Label>
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Você ainda não tem link. <Link className="text-primary underline" to="/links-inteligentes">Crie um link inteligente</Link> primeiro.
            </p>
          ) : (
            <Select id="cp-link" value={linkId} onChange={(e) => setLinkId(e.target.value)}>
              <option value="">Escolha…</option>
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name || l.slug} (/{l.slug})
                </option>
              ))}
            </Select>
          )}
          <p className="text-xs text-muted-foreground">Os cliques da campanha são as visitas a este link no período.</p>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Grupos de WhatsApp (até {MAX_GRUPOS_CAMPANHA})</legend>
          {grupos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum grupo de WhatsApp encontrado. Conecte o WhatsApp em <Link className="text-primary underline" to="/canais">Canais</Link>.
            </p>
          ) : (
            <ul className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
              {grupos.map((g) => (
                <li key={g.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox checked={escolhidos.includes(g.id)} onChange={() => alternar(g.id)} />
                    <span className="min-w-0 truncate">{g.name || 'Grupo sem nome'}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Marque os grupos para onde o link leva. O painel não confere isso: se marcar o grupo errado, as entradas contadas serão as dele.
          </p>
        </fieldset>
        {erro && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {erro}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={aoFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando && <Loader2 className="animate-spin" />} {campanha ? 'Salvar' : 'Criar campanha'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function TabelaDiaria({ serie, custoDiario }: { serie: PontoCampanha[]; custoDiario: boolean }) {
  if (serie.length === 0) return <p className="text-sm text-muted-foreground">A campanha ainda não começou.</p>;
  const dinheiro = (c: number | null) => (c === null ? '—' : formatarCentavos(c));
  return (
    <>
      <div className="max-h-72 overflow-auto rounded-md border">
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 bg-secondary text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">Dia</th>
              <th className="px-2 py-1.5 text-right font-medium">Visitas</th>
              <th className="px-2 py-1.5 text-right font-medium">Botão</th>
              <th className="px-2 py-1.5 text-right font-medium">Entradas</th>
              {custoDiario && <th className="px-2 py-1.5 text-right font-medium">Gasto</th>}
              {custoDiario && <th className="px-2 py-1.5 text-right font-medium whitespace-nowrap">Custo est.</th>}
            </tr>
          </thead>
          <tbody>
            {serie.map((p) => (
              <tr key={p.dia} className="border-t">
                <td className="px-2 py-1.5">{brDiaCurto(p.dia)}</td>
                <td className="px-2 py-1.5 text-right">{p.visitas}</td>
                <td className="px-2 py-1.5 text-right">{p.botao}</td>
                <td className="px-2 py-1.5 text-right">{p.entradas}</td>
                {custoDiario && <td className="px-2 py-1.5 text-right whitespace-nowrap">{dinheiro(p.gasto_centavos)}</td>}
                {custoDiario && <td className="px-2 py-1.5 text-right whitespace-nowrap">{dinheiro(p.custo_por_entrada_centavos)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!custoDiario && <p className="mt-1 text-xs text-muted-foreground">Gasto e custo por dia só aparecem quando todos os lançamentos têm dia. Com um lançamento sem dia, repartir seria inventar.</p>}
    </>
  );
}

function Detalhe({ campanha, aoFechar, aoMudar }: { campanha: CampanhaLinha; aoFechar: () => void; aoMudar: () => void }) {
  const [versao, setVersao] = useState(0);
  const { dados, carregando, erro } = useConsulta(async () => {
    const r = await chamarWorker<DetalheDados>(`/campanhas/${campanha.id}`, undefined, 'GET');
    if (!r.ok) throw new Error(r.erro);
    return r;
  }, [campanha.id, versao]);
  const [valor, setValor] = useState('');
  const [dia, setDia] = useState('');
  const [erroGasto, setErroGasto] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const hoje = diaBrasilia();
  const maxDia = campanha.ends_on < hoje ? campanha.ends_on : hoje;

  const mudou = () => {
    setVersao((v) => v + 1);
    aoMudar();
  };

  async function lancar() {
    const centavos = centavosDeTexto(valor);
    if (centavos === null) return setErroGasto('Digite o valor em reais, por exemplo 25,90.');
    setErroGasto(null);
    setOcupado(true);
    const r = await chamarWorker(`/campanhas/${campanha.id}/gastos`, { amount_cents: centavos, day: dia || null });
    setOcupado(false);
    if (!r.ok) return setErroGasto(r.erro);
    setValor('');
    setDia('');
    mudou();
  }

  async function apagar(g: Gasto) {
    setOcupado(true);
    const r = await chamarWorker(`/campanhas/${campanha.id}/gastos/${g.id}`, undefined, 'DELETE');
    setOcupado(false);
    if (!r.ok) return setErroGasto(r.erro);
    mudou();
  }

  return (
    <Dialog aberto aoFechar={aoFechar} titulo={campanha.name} subtitulo={`${brDia(campanha.starts_on)} a ${brDia(campanha.ends_on)}`} className="sm:max-w-3xl">
      {carregando && !dados && <Carregando />}
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      {dados && (
        <div className="space-y-5">
          <AvisoEstimativa />
          <Numeros r={dados.resumo} />

          {(dados.sobreposicoes.length > 0 || dados.monitoramento_incompleto.length > 0 || dados.grupos_removidos > 0 || dados.truncado) && (
            <div className="space-y-2">
              {dados.sobreposicoes.map((s) => (
                <Alerta key={s.campanha_id}>
                  A campanha <strong>{s.nome}</strong> usa {s.grupos.length === 1 ? 'o mesmo grupo' : 'os mesmos grupos'} ({s.grupos.map((g) => g || 'sem nome').join(', ')}) em dias que se cruzam com esta. As entradas desses dias aparecem inteiras nas duas campanhas: não some os números delas.
                </Alerta>
              ))}
              {dados.monitoramento_incompleto.map((m, i) => (
                <Alerta key={i}>
                  {m.desde ? (
                    <>
                      O Monitoramento só tem dados do grupo <strong>{m.grupo || 'sem nome'}</strong> a partir de {brDia(m.desde)}. Entradas anteriores não foram registradas: o total pode estar menor e o custo, maior que o verdadeiro.
                    </>
                  ) : (
                    <>
                      O Monitoramento ainda não registrou nenhuma entrada ou saída do grupo <strong>{m.grupo || 'sem nome'}</strong>. Se o WhatsApp não estava conectado no período, as entradas dele não foram contadas.
                    </>
                  )}
                </Alerta>
              ))}
              {dados.grupos_removidos > 0 && (
                <Alerta>
                  {dados.grupos_removidos === 1 ? 'Um grupo desta campanha foi excluído' : `${dados.grupos_removidos} grupos desta campanha foram excluídos`} e não entra mais na conta.
                </Alerta>
              )}
              {dados.truncado && <Alerta>Muitos registros: os números mostram só os 20 mil primeiros de cada tipo.</Alerta>}
            </div>
          )}

          <section>
            <h3 className="mb-2 text-sm font-medium">Gasto</h3>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-32 space-y-1">
                <Label htmlFor="cp-valor">Valor (R$)</Label>
                <Input id="cp-valor" inputMode="decimal" placeholder="25,90" value={valor} onChange={(e) => setValor(e.target.value)} />
              </div>
              <div className="w-40 space-y-1">
                <Label htmlFor="cp-dia">Dia (opcional)</Label>
                <Input id="cp-dia" type="date" min={campanha.starts_on} max={maxDia} value={dia} onChange={(e) => setDia(e.target.value)} />
              </div>
              <Button onClick={lancar} disabled={ocupado}>
                {ocupado ? <Loader2 className="animate-spin" /> : <Plus />} Lançar
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Sem dia, o valor vale para o período todo. Com dia, entra na tabela diária.</p>
            {erroGasto && (
              <p role="alert" className="mt-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {erroGasto}
              </p>
            )}
            {dados.gastos.length > 0 && (
              <ul className="mt-3 divide-y rounded-md border text-sm">
                {dados.gastos.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="text-muted-foreground">{g.day ? brDia(g.day) : 'Período todo'}</span>
                    <span className="flex items-center gap-1">
                      <span className="font-medium tabular-nums">{formatarCentavos(g.amount_cents)}</span>
                      <Button size="icon" variant="ghost" aria-label={`Apagar lançamento de ${formatarCentavos(g.amount_cents)}`} disabled={ocupado} onClick={() => apagar(g)}>
                        <Trash2 />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-medium">Dia a dia</h3>
            <TabelaDiaria serie={dados.resumo.serie} custoDiario={dados.resumo.custo_diario} />
            <p className="mt-2 text-xs text-muted-foreground">
              Visitas e cliques no botão são do link {dados.link ? <span className="font-mono">/{dados.link.slug}</span> : '(excluído)'}, sem robôs de prévia. Não são pessoas únicas. Entradas vêm do Monitoramento e contam cada vez que alguém entra, inclusive quem saiu e voltou.
            </p>
          </section>
        </div>
      )}
    </Dialog>
  );
}

function Conteudo() {
  const [versao, setVersao] = useState(0);
  const { dados, carregando, erro } = useConsulta(carregar, [versao]);
  const [editando, setEditando] = useState<CampanhaLinha | 'novo' | null>(null);
  const [detalhe, setDetalhe] = useState<CampanhaLinha | null>(null);
  const [excluindo, setExcluindo] = useState<CampanhaLinha | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  async function excluir() {
    if (!excluindo) return;
    setOcupado(true);
    const r = await chamarWorker(`/campanhas/${excluindo.id}`, undefined, 'DELETE');
    setOcupado(false);
    setErroAcao(r.ok ? null : r.erro);
    setExcluindo(null);
    recarregar();
  }

  if (workerNaoConfigurado) return <p className="text-sm text-destructive">O endereço do worker (VITE_WORKER_URL) não está configurado no painel.</p>;
  if (carregando && !dados) return <Carregando />;
  if (erro) return <p className="text-sm text-destructive">{erro}</p>;

  return (
    <>
      <div className="mb-4">
        <AvisoEstimativa />
      </div>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditando('novo')}>
          <Plus /> Nova campanha
        </Button>
      </div>
      {erroAcao && <p role="alert" className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{erroAcao}</p>}

      {dados && dados.campanhas.length === 0 ? (
        <EmptyState
          icone={Target}
          titulo="Nenhuma campanha criada ainda"
          descricao="Crie uma campanha para juntar o gasto que você digita, as visitas de um link e as entradas dos grupos no mesmo período."
          acao={<Button onClick={() => setEditando('novo')}><Plus /> Criar a primeira campanha</Button>}
        />
      ) : (
        <div className="space-y-3">
          {dados?.campanhas.map((c) => (
            <Card key={c.id}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="truncate">{c.name}</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {brDia(c.starts_on)} a {brDia(c.ends_on)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDetalhe(c)}>
                    <BarChart3 /> Detalhes e gasto
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditando(c)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Excluir" onClick={() => setExcluindo(c)}>
                    <Trash2 />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  {c.link ? <span className="font-mono text-xs text-muted-foreground">/{c.link.slug}</span> : <Badge variant="secondary">link excluído</Badge>}
                  {c.grupos.map((g) => (
                    <Badge key={g.id} variant="secondary" className="max-w-full truncate">
                      {g.name || 'Grupo sem nome'}
                    </Badge>
                  ))}
                  {c.sobreposicoes > 0 && (
                    <Badge variant="outline" className="border-warning/50 text-warning">
                      divide grupo com {c.sobreposicoes === 1 ? 'outra campanha' : `${c.sobreposicoes} campanhas`}
                    </Badge>
                  )}
                </div>
                <Numeros r={c.resumo} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {editando && dados && (
        <Formulario
          campanha={editando === 'novo' ? null : editando}
          links={dados.links}
          grupos={dados.grupos}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            recarregar();
          }}
        />
      )}
      {detalhe && <Detalhe campanha={detalhe} aoFechar={() => setDetalhe(null)} aoMudar={recarregar} />}
      <Confirmar
        aberto={!!excluindo}
        titulo="Excluir campanha?"
        texto={excluindo ? `A campanha "${excluindo.name}" e os gastos lançados nela são apagados. O link, os cliques e os grupos continuam. Isso não pode ser desfeito.` : ''}
        ocupado={ocupado}
        aoConfirmar={excluir}
        aoCancelar={() => setExcluindo(null)}
      />
    </>
  );
}

export function Campanhas() {
  return (
    <>
      <PageHeader ajuda="campanhas" titulo="Campanhas" subtitulo="Junte gasto, link e grupos num período para estimar quanto custa cada entrada." />
      <Bloqueado recurso="campanhas">
        <Conteudo />
      </Bloqueado>
    </>
  );
}
