import { CHAVES_UTM, MAX_DESTINOS_LINK, validarLink, type RotacaoLink } from '@intelligentflow/core';
import { BarChart3, Check, Copy, Link2, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Bloqueado } from '@/components/Bloqueado';
import { Carregando } from '@/components/Carregando';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { GraficoSeteDias } from '@/components/GraficoSeteDias';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useConsulta } from '@/lib/useConsulta';
import { chamarWorker, workerNaoConfigurado } from '@/lib/worker';

const HOST_PADRAO = 'go.intelligentflow.app.br';

interface LinkLinha {
  id: string;
  slug: string;
  name: string | null;
  targets: { type: 'url'; url: string }[];
  rotation: string;
  utm: Record<string, string>;
  bridge_page_id: string | null;
  cliques: { hoje: number; sete_dias: number; total: number };
}
interface Lista {
  host: string | null;
  links: LinkLinha[];
}
interface Stats {
  serie: { dia: string; rotulo: string; total: number }[];
  total: number;
  por_origem: { rotulo: string; total: number }[];
  por_dispositivo: { rotulo: string; total: number }[];
  /** Cliques no botão da página ponte nos mesmos 7 dias (fora de `total`). Worker antigo não manda. */
  botao?: number;
  truncado: boolean;
}

const ROTULO_DISPOSITIVO: Record<string, string> = { mobile: 'Celular', desktop: 'Computador' };
const ROTULO_ROTACAO: Record<string, string> = { unico: 'Destino único', aleatorio: 'Aleatório' };

async function carregar(): Promise<Lista> {
  const r = await chamarWorker<Lista>('/links', undefined, 'GET');
  if (!r.ok) throw new Error(r.erro);
  return r;
}

const urlDoLink = (host: string, slug: string) => `https://${host}/${slug}`;

function sugerirSlug(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function BotaoCopiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copie o link:', texto);
    }
  }
  return (
    <Button size="sm" variant="outline" onClick={copiar}>
      {copiado ? <Check /> : <Copy />} {copiado ? 'Copiado' : 'Copiar'}
    </Button>
  );
}

function Formulario({ host, link, aoFechar, aoSalvar }: { host: string; link: LinkLinha | null; aoFechar: () => void; aoSalvar: () => void }) {
  const paginas = useConsulta(async () => {
    const r = await chamarWorker<{ paginas: { id: string; title: string | null }[] }>('/paginas-ponte', undefined, 'GET');
    if (!r.ok) throw new Error(r.erro);
    return r.paginas;
  }, []);
  const [paginaId, setPaginaId] = useState(link?.bridge_page_id ?? '');
  const [nome, setNome] = useState(link?.name ?? '');
  const [slug, setSlug] = useState(link?.slug ?? '');
  const [slugEditado, setSlugEditado] = useState(false);
  const [destinos, setDestinos] = useState<string[]>(link?.targets.map((t) => t.url) ?? ['']);
  const [rotacao, setRotacao] = useState<RotacaoLink>((link?.rotation as RotacaoLink) ?? 'unico');
  const [utm, setUtm] = useState<Record<string, string>>(link?.utm ?? {});
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    const corpo = { name: nome, slug, targets: destinos.map((url) => ({ type: 'url', url: url.trim() })), rotation: rotacao, utm: Object.fromEntries(Object.entries(utm).filter(([, v]) => v.trim())), bridge_page_id: paginaId || null };
    const v = validarLink(corpo, { exigirSlug: !link });
    if (!v.ok) return setErro(v.erro);
    setErro(null);
    setSalvando(true);
    const r = await chamarWorker(link ? `/links/${link.id}` : '/links', corpo);
    setSalvando(false);
    if (!r.ok) return setErro(r.erro);
    aoSalvar();
  }

  return (
    <Dialog aberto aoFechar={aoFechar} titulo={link ? 'Editar link' : 'Novo link'} subtitulo="Link curto para entrar no seu canal ou grupo.">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="lk-nome">Nome (só para você)</Label>
          <Input
            id="lk-nome"
            value={nome}
            maxLength={80}
            placeholder="Ex.: Canal no Telegram — bio do Instagram"
            onChange={(e) => {
              setNome(e.target.value);
              if (!link && !slugEditado) setSlug(sugerirSlug(e.target.value));
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lk-slug">Endereço</Label>
          <div className="flex items-center gap-1 text-sm">
            <span className="shrink-0 text-muted-foreground">{host}/</span>
            <Input
              id="lk-slug"
              className="font-mono"
              value={slug}
              maxLength={40}
              disabled={!!link}
              placeholder="ofertas-br"
              onChange={(e) => {
                setSlug(e.target.value.toLowerCase());
                setSlugEditado(true);
              }}
            />
          </div>
          <p className="text-xs text-muted-foreground">{link ? 'O endereço não muda depois de criado (links já divulgados continuariam apontando para ele).' : '3 a 40 caracteres: letras minúsculas, números e hífen.'}</p>
        </div>
        <div className="space-y-1.5">
          <Label>Destino{destinos.length > 1 ? 's' : ''}</Label>
          {destinos.map((d, i) => (
            <div key={i} className="flex gap-2">
              <Input
                aria-label={`Destino ${i + 1}`}
                value={d}
                placeholder="https://t.me/seucanal ou https://chat.whatsapp.com/…"
                onChange={(e) => setDestinos(destinos.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {destinos.length > 1 && (
                <Button size="icon" variant="ghost" aria-label={`Remover destino ${i + 1}`} onClick={() => setDestinos(destinos.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              )}
            </div>
          ))}
          {destinos.length < MAX_DESTINOS_LINK && (
            <Button size="sm" variant="ghost" onClick={() => setDestinos([...destinos, ''])}>
              <Plus /> Adicionar outro destino
            </Button>
          )}
          <p className="text-xs text-muted-foreground">Aceitamos links de WhatsApp, Telegram e Instagram, e do próprio painel.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lk-rot">Rotação entre destinos</Label>
          <Select id="lk-rot" value={rotacao} onChange={(e) => setRotacao(e.target.value as RotacaoLink)}>
            <option value="unico">Único — sempre o primeiro destino</option>
            <option value="aleatorio">Aleatório — sorteia entre os destinos</option>
            <option value="enche_e_passa" disabled>
              Enche e passa — em breve
            </option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lk-pagina">Página ponte (opcional)</Label>
          <Select id="lk-pagina" value={paginaId} onChange={(e) => setPaginaId(e.target.value)}>
            <option value="">Nenhuma (vai direto)</option>
            {paginas.dados?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title || 'Sem título'}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">
            {paginas.erro ? 'Não foi possível carregar as páginas ponte.' : 'Quem abrir o link vê essa página antes de entrar no grupo. Crie páginas em Páginas Ponte.'}
          </p>
        </div>
        <details className="rounded-md border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">UTMs padrão (opcional)</summary>
          <p className="my-2 text-xs text-muted-foreground">Usadas quando o clique chega sem UTM. Se o endereço trouxer o seu, vale o do endereço.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {CHAVES_UTM.map((k) => (
              <Input key={k} aria-label={k} className="font-mono" maxLength={100} placeholder={k} value={utm[k] ?? ''} onChange={(e) => setUtm({ ...utm, [k]: e.target.value })} />
            ))}
          </div>
        </details>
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
            {salvando && <Loader2 className="animate-spin" />} {link ? 'Salvar' : 'Criar link'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Quebra({ titulo, linhas, rotulo }: { titulo: string; linhas: { rotulo: string; total: number }[]; rotulo?: (r: string) => string }) {
  const max = Math.max(1, ...linhas.map((l) => l.total));
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{titulo}</h3>
      {linhas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum clique ainda.</p>
      ) : (
        <ul className="space-y-2">
          {linhas.map((l) => (
            <li key={l.rotulo} className="text-sm">
              <div className="flex justify-between gap-2">
                <span className="truncate">{rotulo ? rotulo(l.rotulo) : l.rotulo}</span>
                <span className="tabular-nums text-muted-foreground">{l.total}</span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-secondary">
                <div className="h-full rounded bg-primary" style={{ width: `${(l.total / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Detalhe({ link, host, aoFechar }: { link: LinkLinha; host: string; aoFechar: () => void }) {
  const { dados, carregando, erro } = useConsulta(async () => {
    const r = await chamarWorker<Stats>(`/links/${link.id}/stats`, undefined, 'GET');
    if (!r.ok) throw new Error(r.erro);
    return r;
  }, [link.id]);
  return (
    <Dialog aberto aoFechar={aoFechar} titulo={link.name || link.slug} subtitulo={urlDoLink(host, link.slug)} className="sm:max-w-2xl">
      {carregando && <Carregando />}
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      {dados && (
        <div className="space-y-6">
          <div>
            <h3 className="mb-2 text-sm font-medium">Cliques por dia — últimos 7 dias</h3>
            {dados.total > 0 ? <GraficoSeteDias serie={dados.serie} unidade="Cliques" /> : <p className="text-sm text-muted-foreground">Nenhum clique nos últimos 7 dias.</p>}
            <p className="mt-2 text-xs text-muted-foreground">Não contamos robôs de prévia de link (WhatsApp, Telegram, Facebook). Os números abaixo são dos mesmos 7 dias.</p>
            {dados.truncado && <p className="mt-1 text-xs text-warning">Muitos cliques: mostrando só os 10 mil mais recentes.</p>}
          </div>
          {link.bridge_page_id && typeof dados.botao === 'number' && (
            <div className="rounded-lg border px-4 py-3">
              <p className="text-sm font-medium">Página ponte — últimos 7 dias</p>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="font-semibold text-foreground tabular-nums">{dados.total}</span> {dados.total === 1 ? 'visita' : 'visitas'} à página e{' '}
                <span className="font-semibold text-foreground tabular-nums">{dados.botao}</span> {dados.botao === 1 ? 'clique' : 'cliques'} no botão.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Visita e clique não são pessoas únicas (a mesma pessoa pode abrir e clicar mais de uma vez). O clique no botão é contado à parte: não entra em "Cliques", no gráfico nem nas quebras abaixo, e só existe a partir da atualização que passou a registrá-lo.
              </p>
            </div>
          )}
          <div className="grid gap-6 sm:grid-cols-2">
            <Quebra titulo="Por origem (utm_source)" linhas={dados.por_origem} />
            <Quebra titulo="Por dispositivo" linhas={dados.por_dispositivo} rotulo={(r) => ROTULO_DISPOSITIVO[r] ?? r} />
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Conteudo() {
  const [versao, setVersao] = useState(0);
  const { dados, carregando, erro } = useConsulta(carregar, [versao]);
  const [editando, setEditando] = useState<LinkLinha | 'novo' | null>(null);
  const [detalhe, setDetalhe] = useState<LinkLinha | null>(null);
  const [excluindo, setExcluindo] = useState<LinkLinha | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const host = dados?.host || HOST_PADRAO;

  async function excluir() {
    if (!excluindo) return;
    setOcupado(true);
    const r = await chamarWorker(`/links/${excluindo.id}`, undefined, 'DELETE');
    setOcupado(false);
    if (!r.ok) setErroAcao(r.erro);
    else setErroAcao(null);
    setExcluindo(null);
    recarregar();
  }

  if (workerNaoConfigurado) return <p className="text-sm text-destructive">O endereço do worker (VITE_WORKER_URL) não está configurado no painel.</p>;
  if (carregando && !dados) return <Carregando />;
  if (erro) return <p className="text-sm text-destructive">{erro}</p>;

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditando('novo')}>
          <Plus /> Novo link
        </Button>
      </div>
      {erroAcao && <p role="alert" className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{erroAcao}</p>}

      {dados && dados.links.length === 0 ? (
        <EmptyState
          icone={Link2}
          titulo="Nenhum link criado ainda"
          descricao={
            <>
              Use em bio, story ou anúncio. Acrescente <code className="font-mono text-foreground">?utm_source=instagram</code> ao link para saber de onde veio o clique.
            </>
          }
          acao={<Button onClick={() => setEditando('novo')}><Plus /> Criar o primeiro link</Button>}
        />
      ) : (
        <div className="space-y-3">
          {dados?.links.map((l) => (
            <Card key={l.id}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="truncate">{l.name || l.slug}</CardTitle>
                  <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{urlDoLink(host, l.slug)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <BotaoCopiar texto={urlDoLink(host, l.slug)} />
                  <Button size="sm" variant="outline" onClick={() => setDetalhe(l)}>
                    <BarChart3 /> Detalhes
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditando(l)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Excluir" onClick={() => setExcluindo(l)}>
                    <Trash2 />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <Badge variant="secondary">{ROTULO_ROTACAO[l.rotation] ?? l.rotation}</Badge>
                  {l.bridge_page_id && <Badge variant="secondary">com página ponte</Badge>}
                  {l.targets.map((t, i) => (
                    <span key={i} className="max-w-full truncate font-mono text-xs text-muted-foreground">
                      {t.url.replace(/^https:\/\//, '')}
                    </span>
                  ))}
                </div>
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ['Hoje', l.cliques.hoje],
                      ['7 dias', l.cliques.sete_dias],
                      ['Total', l.cliques.total],
                    ] as const
                  ).map(([rotulo, n]) => (
                    <div key={rotulo} className="rounded-md bg-secondary px-2 py-2">
                      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
                      <dd className="text-lg font-semibold tabular-nums">{n}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ))}
          <p className="text-xs text-muted-foreground">Cliques de pessoas, sem robôs de prévia de link. Não guardamos o IP de quem clica.</p>
        </div>
      )}

      {editando && (
        <Formulario
          host={host}
          link={editando === 'novo' ? null : editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            recarregar();
          }}
        />
      )}
      {detalhe && <Detalhe link={detalhe} host={host} aoFechar={() => setDetalhe(null)} />}
      <Confirmar
        aberto={!!excluindo}
        titulo="Excluir link?"
        texto={excluindo ? `O endereço ${urlDoLink(host, excluindo.slug)} deixa de funcionar e o histórico de cliques é apagado. Isso não pode ser desfeito.` : ''}
        ocupado={ocupado}
        aoConfirmar={excluir}
        aoCancelar={() => setExcluindo(null)}
      />
    </>
  );
}

export function LinksInteligentes() {
  return (
    <>
      <PageHeader ajuda="links" titulo="Links Inteligentes" subtitulo="Links curtos para entrar no seu canal ou grupo, com contagem de cliques." />
      <Bloqueado recurso="links">
        <Conteudo />
      </Bloqueado>
    </>
  );
}
