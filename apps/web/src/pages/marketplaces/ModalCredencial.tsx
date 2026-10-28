import { marketplaceAtivo, type MarketplaceInfo } from '@intelligentflow/core';
import { ChevronDown, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatarDataHora } from '@/lib/datas';
import { chamarWorker } from '@/lib/worker';
import { Mensagem } from './Mensagem';
import type { Aviso, StatusLoja } from './tipos';

// Artigo da Central de ajuda com o passo a passo completo de cada loja (src/ajuda).
const ARTIGO_DA_LOJA: Record<string, string> = {
  shopee: 'conectar-shopee',
  aliexpress: 'conectar-aliexpress',
  mercadolivre: 'conectar-mercado-livre',
};

const CLASSE_TEXTAREA =
  'flex min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm';

export function ModalCredencial({
  loja,
  status,
  aberto,
  aoFechar,
  aoSalvar,
}: {
  loja: MarketplaceInfo;
  status: StatusLoja | undefined;
  aberto: boolean;
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const ativa = marketplaceAtivo(loja);
  const salvo = !!status?.configured;
  const [valores, setValores] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [guia, setGuia] = useState(false);

  // Ao abrir: segredos sempre vazios; campos públicos com o valor salvo.
  useEffect(() => {
    if (!aberto) return;
    setValores(Object.fromEntries(loja.campos.map((c) => [c.chave, c.segredo ? '' : (status?.public_fields?.[c.chave] ?? '')])));
    setAviso(null);
    setGuia(false);
    // Só ao abrir: recarregar o status depois de salvar não pode apagar a mensagem nem o que foi digitado.
  }, [aberto, loja.id]);

  // Com credencial salva, campo secreto em branco = mantém o salvo.
  const faltando = loja.campos.some((c) => c.obrigatorio && !valores[c.chave]?.trim() && !(salvo && c.segredo) && !(c.chave === 'tracking_id'));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setAviso(null);
    const r = await chamarWorker<{ mensagem: string }>(`/credentials/${loja.id}`, { campos: valores });
    setOcupado(false);
    if (!r.ok) {
      setAviso({ tipo: 'erro', texto: r.erro });
      aoSalvar(); // o worker pode ter gravado last_error na credencial que já existia
      return;
    }
    setValores((v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, loja.campos.find((c) => c.chave === k)?.segredo ? '' : x])));
    setAviso({ tipo: 'ok', texto: `${r.mensagem} Credencial salva.` });
    aoSalvar();
  }

  return (
    <Dialog
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          {loja.nome} {loja.experimental && <Badge variant="warning">Experimental</Badge>}
        </span>
      }
      subtitulo={loja.credencial}
    >
      <form onSubmit={salvar} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-success/15 px-2 py-1 text-xs font-medium text-success">
            <ShieldCheck className="size-3.5" /> Criptografado com AES-256-GCM
          </span>
          <Button asChild variant="outline" size="sm">
            <a href={loja.urlPlataforma} target="_blank" rel="noopener noreferrer">
              Abrir plataforma <ExternalLink />
            </a>
          </Button>
        </div>

        {loja.campos.map((c, i) => {
          const bloco = c.bloco && c.bloco !== loja.campos[i - 1]?.bloco ? loja.blocos?.find((b) => b.titulo === c.bloco) : undefined;
          const id = `campo-${loja.id}-${c.chave}`;
          const comum = {
            id,
            value: valores[c.chave] ?? '',
            disabled: !ativa || ocupado,
            autoComplete: 'off',
            spellCheck: false,
            onChange: (e: { target: { value: string } }) => setValores((v) => ({ ...v, [c.chave]: e.target.value })),
          };
          return (
            <div key={c.chave} className="space-y-1.5">
              {bloco && (
                <div className="mb-2 mt-2 rounded-lg border bg-muted p-3">
                  <p className="text-sm font-medium">{bloco.titulo}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{bloco.descricao}</p>
                </div>
              )}
              <Label htmlFor={id}>
                {c.rotulo}
                {c.obrigatorio && <span className="text-destructive">*</span>}
              </Label>
              {c.tipo === 'textarea' ? (
                <textarea {...comum} className={CLASSE_TEXTAREA} placeholder={c.segredo && salvo ? `•••• salvo em ${formatarDataHora(status?.updated_at).split(',')[0]}` : c.placeholder} />
              ) : (
                <Input
                  {...comum}
                  type={c.segredo ? 'password' : 'text'}
                  className="font-mono"
                  placeholder={c.segredo && salvo ? `•••• salvo em ${formatarDataHora(status?.updated_at).split(',')[0]}` : c.placeholder}
                />
              )}
              {c.segredo && salvo && <p className="text-xs text-muted-foreground">Deixe em branco para manter o salvo, ou digite para trocar.</p>}
              {c.ajuda && <p className="text-xs text-muted-foreground">{c.ajuda}</p>}
            </div>
          );
        })}

        {loja.observacao && <p className="rounded-lg border bg-muted p-3 text-xs text-muted-foreground">{loja.observacao}</p>}

        <div>
          <button type="button" onClick={() => setGuia((g) => !g)} className="inline-flex items-center gap-1 text-sm text-primary hover:underline" aria-expanded={guia}>
            {loja.ondeEncontrar.titulo}
            <ChevronDown className={`size-4 transition-transform ${guia ? 'rotate-180' : ''}`} />
          </button>
          {guia && (
            <ol className="mt-2 list-decimal space-y-1 rounded-lg border bg-muted p-3 pl-7 text-sm text-muted-foreground">
              {loja.ondeEncontrar.passos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          )}
          {ARTIGO_DA_LOJA[loja.id] && (
            <Link to={`/ajuda/${ARTIGO_DA_LOJA[loja.id]}`} target="_blank" className="mt-1 inline-block text-xs text-muted-foreground hover:text-foreground hover:underline">
              Guia completo na Central de ajuda →
            </Link>
          )}
        </div>

        <Mensagem aviso={aviso} />

        {ativa ? (
          <Button type="submit" variant="brand" className="w-full" disabled={ocupado || faltando}>
            {ocupado && <Loader2 className="animate-spin" />} Testar e Salvar
          </Button>
        ) : (
          <div className="space-y-1.5">
            <Button type="button" variant="outline" className="w-full" disabled>
              Testar e Salvar
            </Button>
            <p className="text-center text-sm text-muted-foreground">Disponível na Fase {loja.fase}</p>
          </div>
        )}
        <p className="text-center text-xs text-muted-foreground">Só salva se o teste na loja passar. O segredo nunca volta para o navegador.</p>
      </form>
    </Dialog>
  );
}
