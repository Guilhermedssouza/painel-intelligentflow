import {
  BOTAO_PONTE_PADRAO,
  MAX_BOTAO_PONTE,
  MAX_TEXTO_PONTE,
  MAX_TITULO_PONTE,
  renderizarPaginaPonte,
  TEMA_PONTE_PADRAO,
  temaDaPagina,
  validarPaginaPonte,
  type TemaPonte,
} from '@intelligentflow/core';
import { ImagePlus, Loader2, PanelsTopLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Bloqueado } from '@/components/Bloqueado';
import { Carregando } from '@/components/Carregando';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConsulta } from '@/lib/useConsulta';
import { prepararImagem } from '@/lib/imagem';
import { chamarWorker, enviarImagemPonte, workerNaoConfigurado } from '@/lib/worker';

export interface PaginaPonteLinha {
  id: string;
  title: string | null;
  body: string | null;
  image_url: string | null;
  button_text: string | null;
  theme: unknown;
  meta_pixel_id: string | null;
  ga_id: string | null;
  links_em_uso: number;
}

const ROTULO_COR: Record<keyof TemaPonte, string> = { fundo: 'Fundo', texto: 'Texto', botao: 'Botão', textoBotao: 'Texto do botão' };

async function carregar(): Promise<{ paginas: PaginaPonteLinha[] }> {
  const r = await chamarWorker<{ paginas: PaginaPonteLinha[] }>('/paginas-ponte', undefined, 'GET');
  if (!r.ok) throw new Error(r.erro);
  return r;
}

function Formulario({ pagina, aoFechar, aoSalvar }: { pagina: PaginaPonteLinha | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [titulo, setTitulo] = useState(pagina?.title ?? '');
  const [texto, setTexto] = useState(pagina?.body ?? '');
  const [botao, setBotao] = useState(pagina?.button_text ?? BOTAO_PONTE_PADRAO);
  const [imagem, setImagem] = useState(pagina?.image_url ?? '');
  const [tema, setTema] = useState<TemaPonte>(temaDaPagina(pagina?.theme));
  const [pixel, setPixel] = useState(pagina?.meta_pixel_id ?? '');
  const [ga, setGa] = useState(pagina?.ga_id ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [enviandoImagem, setEnviandoImagem] = useState(false);
  const [erroImagem, setErroImagem] = useState<string | null>(null);
  const seletor = useRef<HTMLInputElement>(null);

  async function escolherImagem(arquivo: File | undefined) {
    if (!arquivo) return;
    setErroImagem(null);
    setEnviandoImagem(true);
    const pronta = await prepararImagem(arquivo);
    if (!pronta.ok) {
      setEnviandoImagem(false);
      return setErroImagem(pronta.erro);
    }
    const r = await enviarImagemPonte(pronta.blob);
    setEnviandoImagem(false);
    if (!r.ok) return setErroImagem(r.erro);
    setImagem(r.url);
  }

  const corpo = { title: titulo, body: texto, button_text: botao, image_url: imagem, theme: tema, meta_pixel_id: pixel, ga_id: ga };

  // Prévia com a MESMA função do worker. Pixel desligado e botão sem destino: ninguém é rastreado nem sai da prévia.
  const previa = useMemo(() => {
    const imagemOk = /^https:\/\//i.test(imagem.trim()) ? imagem.trim() : null;
    return renderizarPaginaPonte(
      { title: titulo || 'Título da página', body: texto, image_url: imagemOk, button_text: botao, theme: tema, meta_pixel_id: null, ga_id: null },
      { urlBotao: '#', pixelLigado: false },
    );
  }, [titulo, texto, botao, imagem, tema]);

  async function salvar() {
    const v = validarPaginaPonte(corpo);
    if (!v.ok) return setErro(v.erro);
    setErro(null);
    setSalvando(true);
    const r = await chamarWorker(pagina ? `/paginas-ponte/${pagina.id}` : '/paginas-ponte', corpo);
    setSalvando(false);
    if (!r.ok) return setErro(r.erro);
    aoSalvar();
  }

  return (
    <Dialog aberto aoFechar={aoFechar} titulo={pagina ? 'Editar página ponte' : 'Nova página ponte'} subtitulo="Aparece antes do grupo, quando a pessoa abre o seu Link Inteligente." className="sm:max-w-4xl">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pp-titulo">Título</Label>
            <Input id="pp-titulo" value={titulo} maxLength={MAX_TITULO_PONTE} placeholder="Ex.: Ofertas e Promoções BR" onChange={(e) => setTitulo(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp-texto">Texto</Label>
            <textarea
              id="pp-texto"
              className="min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
              value={texto}
              maxLength={MAX_TEXTO_PONTE}
              placeholder="Conte o que a pessoa vai receber no grupo."
              onChange={(e) => setTexto(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {texto.length}/{MAX_TEXTO_PONTE}. Linha em branco separa parágrafos.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp-botao">Texto do botão</Label>
            <Input id="pp-botao" value={botao} maxLength={MAX_BOTAO_PONTE} onChange={(e) => setBotao(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Imagem (opcional)</Label>
            <input ref={seletor} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { void escolherImagem(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={enviandoImagem} onClick={() => seletor.current?.click()}>
                {enviandoImagem ? <Loader2 className="animate-spin" /> : <ImagePlus />} {imagem ? 'Trocar imagem' : 'Enviar imagem'}
              </Button>
              {imagem && !enviandoImagem && (
                <Button type="button" variant="ghost" size="sm" onClick={() => { setImagem(''); setErroImagem(null); }}>
                  <X /> Remover
                </Button>
              )}
            </div>
            {erroImagem && (
              <p role="alert" className="text-xs text-destructive">
                {erroImagem}
              </p>
            )}
            <p className="text-xs text-muted-foreground">PNG, JPG ou WebP, até 1 MB (imagem maior é reduzida sozinha). Tamanho ideal: 1200 × 630. Ela também aparece na prévia do WhatsApp e do Telegram.</p>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Prefere usar um link de imagem?</summary>
              <Input id="pp-imagem" className="mt-1.5" value={imagem} maxLength={500} placeholder="https://… (link de uma imagem já hospedada)" onChange={(e) => setImagem(e.target.value)} />
            </details>
          </div>
          <div className="space-y-1.5">
            <Label>Cores</Label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(ROTULO_COR) as (keyof TemaPonte)[]).map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="color" aria-label={ROTULO_COR[k]} className="h-8 w-10 cursor-pointer rounded border bg-transparent" value={tema[k].toLowerCase()} onChange={(e) => setTema({ ...tema, [k]: e.target.value.toUpperCase() })} />
                  {ROTULO_COR[k]}
                </label>
              ))}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setTema({ ...TEMA_PONTE_PADRAO })}>
              Voltar ao padrão
            </Button>
          </div>
          <details className="rounded-md border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Pixel e Analytics (opcional)</summary>
            <div className="my-2 space-y-2">
              <Input aria-label="ID do pixel da Meta" className="font-mono" value={pixel} maxLength={20} placeholder="ID do pixel da Meta (só números)" onChange={(e) => setPixel(e.target.value)} />
              <Input aria-label="ID do Google Analytics" className="font-mono" value={ga} maxLength={17} placeholder="Google Analytics 4: G-XXXXXXXXXX" onChange={(e) => setGa(e.target.value)} />
              <p className="text-xs text-muted-foreground">O pixel registra a visita (PageView) e o clique no botão (Lead). Fica desligado na prévia.</p>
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
              {salvando && <Loader2 className="animate-spin" />} {pagina ? 'Salvar' : 'Criar página'}
            </Button>
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium">Prévia</p>
          <iframe title="Prévia da página ponte" sandbox="allow-scripts" srcDoc={previa} className="h-[28rem] w-full rounded-md border bg-white md:h-[34rem]" />
        </div>
      </div>
    </Dialog>
  );
}

function Conteudo() {
  const [versao, setVersao] = useState(0);
  const { dados, carregando, erro } = useConsulta(carregar, [versao]);
  const [editando, setEditando] = useState<PaginaPonteLinha | 'nova' | null>(null);
  const [excluindo, setExcluindo] = useState<PaginaPonteLinha | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  async function excluir() {
    if (!excluindo) return;
    setOcupado(true);
    const r = await chamarWorker(`/paginas-ponte/${excluindo.id}`, undefined, 'DELETE');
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
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditando('nova')}>
          <Plus /> Nova página
        </Button>
      </div>
      {erroAcao && (
        <p role="alert" className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {erroAcao}
        </p>
      )}
      {dados && dados.paginas.length === 0 ? (
        <EmptyState
          icone={PanelsTopLeft}
          titulo="Nenhuma página ponte criada ainda"
          descricao="Crie uma página e escolha-a ao editar um Link Inteligente: quem abrir o link vê a página antes de entrar no grupo."
          acao={
            <Button onClick={() => setEditando('nova')}>
              <Plus /> Criar a primeira página
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {dados?.paginas.map((p) => (
            <Card key={p.id}>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="truncate">{p.title || 'Sem título'}</CardTitle>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{p.links_em_uso === 0 ? 'Nenhum link usa' : p.links_em_uso === 1 ? '1 link usa' : `${p.links_em_uso} links usam`}</Badge>
                    {(p.meta_pixel_id || p.ga_id) && <Badge variant="secondary">Com pixel</Badge>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="icon" variant="ghost" aria-label="Editar" onClick={() => setEditando(p)}>
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Excluir" onClick={() => setExcluindo(p)}>
                    <Trash2 />
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
      {editando && (
        <Formulario
          pagina={editando === 'nova' ? null : editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            recarregar();
          }}
        />
      )}
      <Confirmar
        aberto={!!excluindo}
        titulo="Excluir página ponte?"
        texto={
          excluindo
            ? excluindo.links_em_uso > 0
              ? `${excluindo.links_em_uso === 1 ? '1 link usa' : `${excluindo.links_em_uso} links usam`} esta página e voltará a ir direto para o destino. Isso não pode ser desfeito.`
              : 'Isso não pode ser desfeito.'
            : ''
        }
        ocupado={ocupado}
        aoConfirmar={excluir}
        aoCancelar={() => setExcluindo(null)}
      />
    </>
  );
}

export function PaginasPonte() {
  return (
    <>
      <PageHeader ajuda="paginasPonte" titulo="Páginas Ponte" subtitulo="Personalize a página exibida antes do grupo." />
      <Bloqueado recurso="paginas_ponte">
        <Conteudo />
      </Bloqueado>
    </>
  );
}
