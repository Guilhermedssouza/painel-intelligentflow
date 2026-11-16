import { avisoForaDoPrazo, CONFIRMACAO_FORA_DO_PRAZO, confirmaForaDoPrazo, diaBrasiliaDe, formatarDia, MAX_MOTIVO_REEMBOLSO, MAX_VALOR_REEMBOLSO, planoSuperior, PLANOS_VENDAVEIS, somarDias } from '@intelligentflow/core';
import { Check, Copy, KeyRound, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Confirmar } from '@/components/Confirmar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { LicencaAdmin } from '@/lib/admin';
import { formatarDataHora } from '@/lib/datas';
import { chamarWorker } from '@/lib/worker';

const NOME_PLANO: Record<string, string> = { basico: 'Básico', profissional: 'Profissional', premium: 'Premium' };
const ROTULO_STATUS: Record<LicencaAdmin['status'], string> = { disponivel: 'Disponível', usada: 'Usada', revogada: 'Revogada', expirada: 'Expirada', reembolsada: 'Reembolsada' };

/**
 * Licenças de acesso (venda manual). A licença aparece UMA vez, na resposta de "Gerar": o servidor guarda só o hash e a
 * listagem nunca a devolve. Ela vive só no estado deste componente (nada de localStorage), e some ao fechar o aviso.
 */
export function AdminLicencas({ aoMudar }: { aoMudar: () => Promise<void> }) {
  const [rotulo, setRotulo] = useState('');
  const [plano, setPlano] = useState<string>('basico');
  const [dias, setDias] = useState('30');
  const [validaAte, setValidaAte] = useState(() => somarDias(diaBrasiliaDe(Date.now()), 30));
  const [bonusPlano, setBonusPlano] = useState('');
  const [bonusDias, setBonusDias] = useState('30');
  const [vendidaEm, setVendidaEm] = useState(() => diaBrasiliaDe(Date.now()));
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [gerada, setGerada] = useState<{ licenca: string; rotulo: string; plano: string; dias: number; bonus: { plano: string; dias: number } | null } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [lista, setLista] = useState<LicencaAdmin[] | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [revogar, setRevogar] = useState<LicencaAdmin | null>(null);
  const [reembolsar, setReembolsar] = useState<LicencaAdmin | null>(null);
  const [motivo, setMotivo] = useState('');
  const [valor, setValor] = useState('');
  const [palavra, setPalavra] = useState('');
  const [erroReembolso, setErroReembolso] = useState<string | null>(null);
  const [avisoReembolso, setAvisoReembolso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const r = await chamarWorker<{ licencas: LicencaAdmin[] }>('/admin/licencas', undefined, 'GET');
    if (r.ok) {
      setLista(r.licencas);
      setErroLista(null);
    } else setErroLista(r.erro);
  }, []);
  useEffect(() => void carregar(), [carregar]);

  async function gerar(e: React.FormEvent) {
    e.preventDefault();
    setFalha(null);
    setGerada(null);
    setCopiado(false);
    setOcupado(true);
    const r = await chamarWorker<{ licenca: string; rotulo: string; plano: string; dias: number; bonus: { plano: string; dias: number } | null }>('/admin/licencas', {
      rotulo,
      plano,
      dias: Number(dias),
      valida_ate: validaAte,
      vendida_em: vendidaEm,
      ...(bonusPlano ? { bonus_plano: bonusPlano, bonus_dias: Number(bonusDias) } : {}),
    });
    setOcupado(false);
    if (!r.ok) return setFalha(r.erro);
    setGerada({ licenca: r.licenca, rotulo: r.rotulo, plano: r.plano, dias: r.dias, bonus: r.bonus });
    setBonusPlano('');
    setRotulo('');
    await carregar();
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }

  async function confirmarRevogar() {
    if (!revogar) return;
    setOcupado(true);
    const r = await chamarWorker(`/admin/licencas/${revogar.id}/revogar`, {});
    setOcupado(false);
    setRevogar(null);
    if (!r.ok) setErroLista(r.erro);
    await carregar();
    await aoMudar();
  }

  function abrirReembolso(l: LicencaAdmin) {
    setReembolsar(l);
    setMotivo('');
    setValor('');
    setPalavra('');
    setErroReembolso(null);
  }

  async function confirmarReembolso() {
    if (!reembolsar) return;
    setOcupado(true);
    setErroReembolso(null);
    const r = await chamarWorker<{ conta_bloqueada: boolean; aviso?: string }>(`/admin/licencas/${reembolsar.id}/reembolsar`, { motivo, valor, ...(palavra ? { confirmacao: palavra } : {}) });
    setOcupado(false);
    if (!r.ok) return setErroReembolso(r.erro);
    setReembolsar(null);
    setAvisoReembolso(r.aviso ?? (r.conta_bloqueada ? 'Reembolso registrado e a conta foi bloqueada (motivo: reembolso).' : 'Reembolso registrado.'));
    await carregar();
    await aoMudar();
  }

  const foraDoPrazo = reembolsar ? !reembolsar.reembolso_dentro_do_prazo : false;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-4" /> Licenças de acesso
        </CardTitle>
        <CardDescription>
          Venda manual: gere a licença, mande ao cliente e ele cola em <span className="font-mono">/cadastro</span> (conta nova) ou na faixa do painel (renovar). Cada licença vale uma vez.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={gerar} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" autoComplete="off">
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
            <Label htmlFor="lic-rotulo">Cliente</Label>
            <Input id="lic-rotulo" required maxLength={80} value={rotulo} onChange={(e) => setRotulo(e.target.value)} placeholder="Nome de quem comprou" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lic-plano">Plano</Label>
            <Select id="lic-plano" value={plano} onChange={(e) => setPlano(e.target.value)}>
              {PLANOS_VENDAVEIS.map((p) => (
                <option key={p} value={p}>
                  {NOME_PLANO[p]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lic-dias">Dias de acesso</Label>
            <Input id="lic-dias" type="number" inputMode="numeric" required min={1} max={730} value={dias} onChange={(e) => setDias(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lic-valida">Pode ser resgatada até</Label>
            <Input id="lic-valida" type="date" required value={validaAte} onChange={(e) => setValidaAte(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lic-venda">Data da venda</Label>
            <Input id="lic-venda" type="date" required max={diaBrasiliaDe(Date.now())} value={vendidaEm} onChange={(e) => setVendidaEm(e.target.value)} />
            <p className="text-xs text-muted-foreground">Conta o reembolso de 7 dias. Não pode ser futura.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lic-bonus-plano">Bônus (opcional)</Label>
            <Select id="lic-bonus-plano" value={bonusPlano} onChange={(e) => setBonusPlano(e.target.value)}>
              <option value="">Sem bônus</option>
              {PLANOS_VENDAVEIS.filter((p) => planoSuperior(p, plano)).map((p) => (
                <option key={p} value={p}>
                  {NOME_PLANO[p]} grátis
                </option>
              ))}
            </Select>
          </div>
          {bonusPlano && (
            <div className="space-y-1.5">
              <Label htmlFor="lic-bonus-dias">Dias de bônus</Label>
              <Input id="lic-bonus-dias" type="number" inputMode="numeric" required min={1} max={Number(dias) || 1} value={bonusDias} onChange={(e) => setBonusDias(e.target.value)} />
              <p className="text-xs text-muted-foreground">Fica dentro dos {dias || 0} dias pagos (não soma). Depois a conta volta ao plano pago. Um bônus por conta.</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
            <Button type="submit" disabled={ocupado}>
              {ocupado && <Loader2 className="animate-spin" />} Gerar licença
            </Button>
            {falha && <p className="text-sm text-destructive">{falha}</p>}
          </div>
        </form>

        {gerada && (
          <div className="rounded-lg border border-success/40 bg-success/10 p-4 text-sm" role="status">
            <p className="font-medium">Licença de {gerada.rotulo} gerada. Copie agora: ela não aparece de novo.</p>
            <p className="mt-2 break-all font-mono text-base">{gerada.licenca}</p>
            <p className="mt-1 text-muted-foreground">
              {NOME_PLANO[gerada.plano] ?? gerada.plano}, {gerada.dias} dias
              {gerada.bonus ? `, com ${NOME_PLANO[gerada.bonus.plano] ?? gerada.bonus.plano} grátis nos primeiros ${gerada.bonus.dias} dias.` : '.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copiar(`Sua licença IntelligentFlow: ${gerada.licenca}\nCrie sua conta em ${window.location.origin}/cadastro`)}
              >
                {copiado ? <Check /> : <Copy />} {copiado ? 'Copiado' : 'Copiar com instruções'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setGerada(null)}>
                Já copiei, fechar
              </Button>
            </div>
          </div>
        )}

        {erroLista && <p className="text-sm text-destructive">{erroLista}</p>}
        {avisoReembolso && (
          <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm">
            {avisoReembolso}
          </p>
        )}
        {lista && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Cliente</th>
                  <th className="py-2 pr-3 font-medium">Plano</th>
                  <th className="py-2 pr-3 font-medium">Venda e reembolso</th>
                  <th className="py-2 pr-3 font-medium">Resgatável até</th>
                  <th className="py-2 pr-3 font-medium">Situação</th>
                  <th className="py-2 pr-3 font-medium">Usada por</th>
                  <th className="py-2 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {lista.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-4 text-muted-foreground">
                      Nenhuma licença gerada ainda.
                    </td>
                  </tr>
                )}
                {lista.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-medium">{l.rotulo}</td>
                    <td className="py-2.5 pr-3">
                      {NOME_PLANO[l.plano] ?? l.plano} · {l.dias} dias
                      {l.bonus && <p className="text-xs text-muted-foreground">+ {NOME_PLANO[l.bonus.plano] ?? l.bonus.plano} grátis por {l.bonus.dias} dias</p>}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      <p className="text-foreground">{l.vendida_em ? `Venda: ${formatarDia(l.vendida_em)}` : `Gerada: ${formatarDataHora(l.criada_em)}`}</p>
                      <p className="text-xs">Reembolso até {formatarDia(l.reembolso_ate)}{l.vendida_em ? '' : ' (licença antiga, sem data de venda)'}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">{formatarDia(l.valida_ate)}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={l.status === 'disponivel' ? 'brand' : l.status === 'usada' ? 'secondary' : 'destructive'}>{ROTULO_STATUS[l.status]}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {l.status === 'usada' ? (
                        <>
                          <p className="text-foreground">{l.conta?.nome ?? 'conta excluída'}</p>
                          <p className="text-xs">
                            {l.conta?.email ?? ''} {formatarDataHora(l.usada_em)}
                          </p>
                        </>
                      ) : (
                        l.status === 'reembolsada' ? <span className="text-xs">Reembolsada em {formatarDataHora(l.reembolsada_em)}</span> : '—'
                      )}
                    </td>
                    <td className="py-2.5">
                      <div className="flex gap-1.5">
                        {l.status === 'disponivel' && (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setRevogar(l)}>
                            Revogar
                          </Button>
                        )}
                        {(l.status === 'usada' || l.status === 'revogada' || l.status === 'disponivel') && (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => abrirReembolso(l)}>
                            Reembolsar
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      <Confirmar
        aberto={reembolsar !== null}
        titulo="Reembolsar esta compra?"
        texto={
          reembolsar && (
            <div className="space-y-3">
              <p>
                Compra de <strong>{reembolsar.rotulo}</strong> ({NOME_PLANO[reembolsar.plano] ?? reembolsar.plano}, {reembolsar.dias} dias).{' '}
                {reembolsar.status === 'usada' ? (
                  <>
                    A licença já foi usada: <strong>a conta será bloqueada</strong> (motivo "reembolso"). Nada é apagado.
                    {reembolsar.outras_na_conta > 0 && (
                      <span className="text-destructive"> Atenção: esta conta usou mais {reembolsar.outras_na_conta} licença(s); o bloqueio atinge a conta inteira.</span>
                    )}
                  </>
                ) : (
                  <>A licença ainda não foi usada: ela será revogada.</>
                )}
              </p>
              <p className="text-muted-foreground">
                {reembolsar.base_reembolso === 'venda' ? 'Venda' : 'Licença gerada'} em {formatarDia(reembolsar.vendida_em ?? reembolsar.criada_em.slice(0, 10))}. Prazo de 7 dias corridos até {formatarDia(reembolsar.reembolso_ate)}.
              </p>
              {foraDoPrazo && (
                <p role="alert" className="rounded-md bg-warning/10 px-3 py-2 text-warning">
                  {avisoForaDoPrazo(reembolsar.reembolso_ate, null).replace(/ \(há \d+ dias?\)/, '')}
                </p>
              )}
              <div className="space-y-1">
                <Label htmlFor="reemb-motivo">Motivo</Label>
                <Input id="reemb-motivo" value={motivo} maxLength={MAX_MOTIVO_REEMBOLSO} autoComplete="off" onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: não gostou do painel" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reemb-valor">Valor devolvido (texto livre)</Label>
                <Input id="reemb-valor" value={valor} maxLength={MAX_VALOR_REEMBOLSO} autoComplete="off" onChange={(e) => setValor(e.target.value)} placeholder="Ex.: R$ 49,90 via Pix" />
              </div>
              {foraDoPrazo && (
                <div className="space-y-1">
                  <Label htmlFor="reemb-palavra">
                    Para reembolsar fora do prazo, digite <span className="font-mono">{CONFIRMACAO_FORA_DO_PRAZO}</span>
                  </Label>
                  <Input id="reemb-palavra" value={palavra} autoComplete="off" onChange={(e) => setPalavra(e.target.value)} />
                </div>
              )}
              {erroReembolso && <p className="text-destructive">{erroReembolso}</p>}
            </div>
          )
        }
        rotuloConfirmar="Reembolsar"
        ocupado={ocupado}
        podeConfirmar={!!reembolsar && motivo.trim().length > 0 && valor.trim().length > 0 && (!foraDoPrazo || confirmaForaDoPrazo(palavra))}
        aoConfirmar={() => void confirmarReembolso()}
        aoCancelar={() => setReembolsar(null)}
      />
      <Confirmar
        aberto={revogar !== null}
        titulo="Revogar a licença?"
        texto={revogar && <>A licença de <strong>{revogar.rotulo}</strong> deixa de valer e não dá para desfazer. Só licença que ninguém usou pode ser revogada.</>}
        rotuloConfirmar="Revogar"
        ocupado={ocupado}
        aoConfirmar={() => void confirmarRevogar()}
        aoCancelar={() => setRevogar(null)}
      />
    </Card>
  );
}
