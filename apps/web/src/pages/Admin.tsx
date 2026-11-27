import { confirmaExclusao, formatarDia, gerarSenha, MOTIVO_SUSPENSAO_MAX, rotuloEstadoAssinatura, validarAjusteVencimento } from '@intelligentflow/core';
import { Ban, Check, Copy, Dices, Gift, Loader2, NotebookPen, RotateCcw, Search, ShieldCheck, Trash2, TriangleAlert, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { Carregando } from '@/components/Carregando';
import { AdminLicencas } from '@/components/AdminLicencas';
import { CampoCodigo } from '@/components/CampoCodigo';
import { Confirmar } from '@/components/Confirmar';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { type AlertasAdmin, type ContaAdmin, type EntradaHistoricoAdmin, type ParamsLista, type PlanoAdmin, useEhAdmin } from '@/lib/admin';
import { formatarDataHora } from '@/lib/datas';
import { confirmarCodigo, useMfa } from '@/lib/mfa';
import { chamarWorker } from '@/lib/worker';

interface Lista {
  contas: ContaAdmin[];
  planos: PlanoAdmin[];
  alertas: AlertasAdmin;
  total: number;
  truncado: boolean;
  aviso?: string;
}

const SEM_PARAMS: ParamsLista = { busca: '', plano: '', filtro: '', ordem: '' };

function novaSenha(): string {
  return gerarSenha(crypto.getRandomValues(new Uint8Array(16)));
}

export function Admin() {
  const auth = useAuth();
  const ehAdmin = useEhAdmin(auth.session?.user.id);
  const [lista, setLista] = useState<Lista | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [params, setParams] = useState<ParamsLista>(SEM_PARAMS);
  // O worker recusa com mfa_necessario quando ADMIN_EXIGE_AAL2 está ligada e a sessão só tem senha (aal1).
  const [mfaNecessario, setMfaNecessario] = useState(false);
  const mfa = useMfa(ehAdmin);

  const carregar = useCallback(async () => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    const r = await chamarWorker<Lista>(`/admin/contas${qs.size ? `?${qs}` : ''}`, undefined, 'GET');
    if (r.ok) {
      setLista({ contas: r.contas, planos: r.planos, alertas: r.alertas, total: r.total, truncado: r.truncado, aviso: r.aviso });
      setErro(null);
      setMfaNecessario(false);
    } else if ((r as { mfa_necessario?: boolean }).mfa_necessario) {
      setErro(null);
      setMfaNecessario(true);
    } else {
      setErro(r.erro);
    }
    setCarregando(false);
  }, [params]);

  useEffect(() => {
    if (ehAdmin) void carregar();
    else setCarregando(false);
  }, [ehAdmin, carregar]);

  if (!ehAdmin && !carregando) {
    return (
      <EmptyState icone={ShieldCheck} titulo="Área restrita" descricao="Só o administrador da plataforma acessa esta página." />
    );
  }
  if (carregando && !lista) return <Carregando />;

  // Trava ligada e sessão só com senha: pede o código aqui (nunca no login). Sem autenticador cadastrado, leva a Configurações.
  if (mfaNecessario) {
    if (mfa.carregando) return <Carregando />;
    if (!mfa.fatores.length) return <Navigate to="/configuracoes#autenticador" state={{ deAdmin: true }} replace />;
    return (
      <>
        <PageHeader titulo="Administração" subtitulo="Confirme o código do autenticador para entrar." />
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>Código do autenticador</CardTitle>
            <CardDescription>Abra o aplicativo de códigos e digite os 6 números.</CardDescription>
          </CardHeader>
          <CardContent>
            <CampoCodigo
              id="codigo-admin"
              rotuloBotao="Entrar na Administração"
              aoEnviar={async (codigo) => {
                const r = await confirmarCodigo(mfa.fatores[0]!.id, codigo);
                if (r.ok) {
                  setCarregando(true);
                  await mfa.recarregar();
                  await carregar();
                }
                return r;
              }}
            />
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader titulo="Administração" subtitulo="Crie a conta de outra pessoa e escolha o plano dela. Só você enxerga esta página." />
      {erro && <p className="mb-4 text-sm text-destructive">{erro}</p>}
      {/* Trava desligada: o código é opcional aqui (serve para testar o autenticador antes de ligar ADMIN_EXIGE_AAL2). */}
      {mfa.fatores.length > 0 && mfa.nivel === 'aal1' && (
        <Card className="mb-6 max-w-md">
          <CardHeader>
            <CardTitle>Confirmar com o autenticador</CardTitle>
            <CardDescription>Opcional enquanto a trava do /admin estiver desligada.</CardDescription>
          </CardHeader>
          <CardContent>
            <CampoCodigo id="codigo-admin-opcional" variante="outline" rotuloBotao="Confirmar código" aoEnviar={async (codigo) => {
              const r = await confirmarCodigo(mfa.fatores[0]!.id, codigo);
              if (r.ok) await mfa.recarregar();
              return r;
            }} />
          </CardContent>
        </Card>
      )}
      {lista && (
        <div className="space-y-6">
          <NovaConta planos={lista.planos} aoCriar={carregar} />
          <AdminLicencas aoMudar={carregar} />
          <Contas lista={lista} params={params} aoMudarParams={setParams} aoMudar={carregar} />
        </div>
      )}
    </>
  );
}

function NovaConta({ planos, aoCriar }: { planos: PlanoAdmin[]; aoCriar: () => Promise<void> }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [plano, setPlano] = useState('cortesia');
  const [mostrar, setMostrar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [criada, setCriada] = useState<{ email: string; senha: string; plano: string } | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setFalha(null);
    setCriada(null);
    setOcupado(true);
    const r = await chamarWorker<{ conta: { email: string; plano: string } }>('/admin/contas', { nome, email, senha, plano });
    setOcupado(false);
    if (!r.ok) {
      setFalha(r.erro);
      return;
    }
    // A senha só existe aqui, na tela: o worker não a devolve nem a guarda. Mostra uma vez para o dono repassar.
    setCriada({ email: r.conta.email, senha, plano: r.conta.plano });
    setNome('');
    setEmail('');
    setSenha('');
    setMostrar(false);
    await aoCriar();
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserPlus className="size-4" /> Nova conta
        </CardTitle>
        <CardDescription>O acesso já nasce confirmado. Você escolhe a senha e a repassa à pessoa (ela pode trocar depois em "Esqueci minha senha").</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={criar} className="grid gap-4 sm:grid-cols-2" autoComplete="off">
          <div className="space-y-1.5">
            <Label htmlFor="adm-nome">Nome</Label>
            <Input id="adm-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Ex.: João" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adm-email">E-mail</Label>
            <Input id="adm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adm-senha">Senha (mínimo 10 caracteres)</Label>
            <div className="flex gap-2">
              <Input
                id="adm-senha"
                type={mostrar ? 'text' : 'password'}
                required
                minLength={10}
                maxLength={72}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="new-password"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSenha(novaSenha());
                  setMostrar(true);
                }}
              >
                <Dices /> Gerar
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adm-plano">Plano</Label>
            <Select id="adm-plano" value={plano} onChange={(e) => setPlano(e.target.value)}>
              {planos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={ocupado}>
              {ocupado && <Loader2 className="animate-spin" />} Criar conta
            </Button>
            {falha && <p className="text-sm text-destructive">{falha}</p>}
          </div>
        </form>

        {criada && (
          <div className="mt-4 rounded-lg border border-success/40 bg-success/10 p-4 text-sm" role="status">
            <p className="font-medium">Conta criada. Copie os dados agora: a senha não aparece de novo.</p>
            <p className="mt-2">
              <span className="text-muted-foreground">Endereço:</span> {window.location.origin}
            </p>
            <p>
              <span className="text-muted-foreground">E-mail:</span> {criada.email}
            </p>
            <p>
              <span className="text-muted-foreground">Senha:</span> <code className="font-mono">{criada.senha}</code>
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void copiar(`Painel: ${window.location.origin}\nE-mail: ${criada.email}\nSenha: ${criada.senha}`)}
            >
              {copiado ? <Check /> : <Copy />} {copiado ? 'Copiado' : 'Copiar tudo'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const NOME_FILTRO: Record<Exclude<ParamsLista['filtro'], ''>, string> = { vencendo_7d: 'Vencendo em 7 dias', suspensas: 'Suspensas', em_bonus: 'Em bônus', bloqueadas: 'Bloqueadas por vencimento' };

/** Alertas do topo (sobre todas as contas). Clicar aplica o filtro correspondente. */
function Alertas({ alertas, aoFiltrar }: { alertas: AlertasAdmin; aoFiltrar: (f: ParamsLista['filtro']) => void }) {
  const itens: { chave: keyof AlertasAdmin; rotulo: string; filtro: ParamsLista['filtro']; grave?: boolean }[] = [
    { chave: 'vencendo_7d', rotulo: 'Vencendo em 7 dias', filtro: 'vencendo_7d' },
    { chave: 'bonus_terminando_3d', rotulo: 'Bônus terminando em 3 dias', filtro: 'em_bonus' },
    { chave: 'bloqueadas', rotulo: 'Bloqueadas por vencimento', filtro: 'bloqueadas' },
    { chave: 'bonus_vencido_sem_voltar', rotulo: 'Bônus vencido que não voltou', filtro: '', grave: true },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Alertas">
      {itens.map((i) => {
        const n = alertas[i.chave];
        const aceso = n > 0;
        return (
          <button
            key={i.chave}
            type="button"
            disabled={!i.filtro}
            onClick={() => i.filtro && aoFiltrar(i.filtro)}
            className={`rounded-lg border p-3 text-left text-sm ${aceso ? (i.grave ? 'border-destructive/50 bg-destructive/10' : 'border-warning/50 bg-warning/10') : 'bg-card'}`}
          >
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {aceso && i.grave && <TriangleAlert className="size-3.5 text-destructive" aria-hidden />} {i.rotulo}
            </p>
            <p className="text-2xl font-semibold">{n}</p>
            {i.grave && aceso && <p className="text-xs text-destructive">O job que devolve o plano parou: confira o worker. Os limites já voltaram ao plano pago.</p>}
          </button>
        );
      })}
    </div>
  );
}

function Contas({ lista, params, aoMudarParams, aoMudar }: { lista: Lista; params: ParamsLista; aoMudarParams: (p: ParamsLista) => void; aoMudar: () => Promise<void> }) {
  const { contas, planos } = lista;
  const [busca, setBusca] = useState(params.busca);
  useEffect(() => {
    // Espera o fim da digitação antes de perguntar ao worker (a busca roda lá, sobre todas as contas).
    const t = setTimeout(() => busca !== params.busca && aoMudarParams({ ...params, busca }), 350);
    return () => clearTimeout(t);
  }, [busca, params, aoMudarParams]);
  const [ficha, setFicha] = useState<ContaAdmin | null>(null);
  const [pendente, setPendente] = useState<{ conta: ContaAdmin; plano: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [suspender, setSuspender] = useState<ContaAdmin | null>(null);
  const [motivo, setMotivo] = useState('');
  const [excluir, setExcluir] = useState<ContaAdmin | null>(null);
  const [digitado, setDigitado] = useState('');
  const [ajustar, setAjustar] = useState<ContaAdmin | null>(null);
  const [darBonus, setDarBonus] = useState<ContaAdmin | null>(null);
  const nomePlano = (id: string) => planos.find((p) => p.id === id)?.name ?? id;

  async function alternarSuspensao(conta: ContaAdmin, suspenderAgora: boolean) {
    setOcupado(true);
    setFalha(null);
    setAviso(null);
    const r = await chamarWorker(`/admin/contas/${conta.id}/suspensao`, { suspender: suspenderAgora, motivo: suspenderAgora ? motivo : undefined });
    setOcupado(false);
    setSuspender(null);
    setMotivo('');
    if (!r.ok) return setFalha(r.erro);
    await aoMudar();
  }

  async function confirmarExclusao() {
    if (!excluir) return;
    setOcupado(true);
    setFalha(null);
    setAviso(null);
    const r = await chamarWorker<{ aviso?: string }>(`/admin/contas/${excluir.id}/excluir`, { confirmacao: digitado });
    setOcupado(false);
    setExcluir(null);
    setDigitado('');
    if (!r.ok) return setFalha(r.erro);
    if (r.aviso) setAviso(r.aviso);
    await aoMudar();
  }

  async function trocar() {
    if (!pendente) return;
    setOcupado(true);
    setFalha(null);
    const r = await chamarWorker(`/admin/contas/${pendente.conta.id}/plano`, { plano: pendente.plano });
    setOcupado(false);
    if (!r.ok) {
      setFalha(r.erro);
      setPendente(null);
      return;
    }
    setPendente(null);
    await aoMudar();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Contas ({contas.length}
          {contas.length !== lista.total ? ` de ${lista.total}` : ''})
        </CardTitle>
        <CardDescription>
          Trocar o plano e suspender valem na hora. Conta suspensa não usa o painel e as automações dela param; reativar devolve tudo. A conta do
          administrador não muda por aqui.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 space-y-3">
          <Alertas alertas={lista.alertas} aoFiltrar={(filtro) => aoMudarParams({ ...params, filtro })} />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input aria-label="Buscar cliente" className="pl-8" placeholder="Buscar por nome, e-mail ou WhatsApp" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <Select aria-label="Filtrar por plano" value={params.plano} onChange={(e) => aoMudarParams({ ...params, plano: e.target.value })}>
              <option value="">Todos os planos</option>
              {planos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Filtrar por situação" value={params.filtro} onChange={(e) => aoMudarParams({ ...params, filtro: e.target.value as ParamsLista['filtro'] })}>
              <option value="">Todas as situações</option>
              {(Object.keys(NOME_FILTRO) as (keyof typeof NOME_FILTRO)[]).map((f) => (
                <option key={f} value={f}>
                  {NOME_FILTRO[f]}
                </option>
              ))}
            </Select>
            <Select aria-label="Ordenar" value={params.ordem} onChange={(e) => aoMudarParams({ ...params, ordem: e.target.value as ParamsLista['ordem'] })}>
              <option value="">Ordem: mais antigas</option>
              <option value="vencimento">Vencimento (mais perto)</option>
              <option value="criada_em">Criada em (mais nova)</option>
              <option value="ultimo_acesso">Último acesso</option>
            </Select>
            <Button
              variant="outline"
              onClick={() => {
                setBusca('');
                aoMudarParams(SEM_PARAMS);
              }}
            >
              Limpar
            </Button>
          </div>
          {lista.truncado && <p className="text-sm text-warning">A lista mostra só as primeiras {lista.total} contas: há mais do que isto no banco. Use a busca.</p>}
          {lista.aviso && <p className="text-sm text-warning">{lista.aviso}</p>}
        </div>
        {falha && <p className="mb-3 text-sm text-destructive">{falha}</p>}
        {aviso && <p className="mb-3 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">{aviso}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="text-xs text-muted-foreground uppercase">
              <tr>
                <th className="py-2 pr-3 font-medium">Conta</th>
                <th className="py-2 pr-3 font-medium">Criada em</th>
                <th className="py-2 pr-3 font-medium">Último acesso</th>
                <th className="py-2 pr-3 font-medium">Plano</th>
                <th className="py-2 pr-3 font-medium">Vencimento</th>
                <th className="py-2 pr-3 font-medium">Uso</th>
                <th className="py-2 font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {contas.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 pr-3">
                    <p className="font-medium">
                      {c.nome ?? '—'} {c.administrador && <Badge variant="brand">Administrador</Badge>}{' '}
                      {c.suspensa && <Badge variant="destructive">Suspensa</Badge>}
                    </p>
                    {c.suspensa && c.motivo_suspensao && <p className="text-xs text-destructive">Motivo: {c.motivo_suspensao}</p>}
                    <p className="text-xs text-muted-foreground">{c.email ?? 'e-mail não encontrado'}</p>
                    {c.ficha && (c.ficha.nome || c.ficha.whatsapp) && (
                      <p className="text-xs text-muted-foreground">
                        {[c.ficha.nome, c.ficha.whatsapp].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-muted-foreground">{formatarDataHora(c.criada_em)}</td>
                  <td className="py-2.5 pr-3 text-muted-foreground">{c.ultimo_login ? formatarDataHora(c.ultimo_login) : 'nunca entrou'}</td>
                  <td className="py-2.5 pr-3">
                    {c.administrador ? (
                      <Badge variant="secondary">{c.plano_nome}</Badge>
                    ) : (
                      <>
                      <Select
                        aria-label={`Plano de ${c.nome ?? c.email ?? 'conta'}`}
                        className="w-44"
                        value={c.plano}
                        onChange={(e) => e.target.value !== c.plano && setPendente({ conta: c, plano: e.target.value })}
                      >
                        {!planos.some((p) => p.id === c.plano) && <option value={c.plano}>{c.plano_nome}</option>}
                        {planos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                      {c.bonus && (
                        <p className={`mt-1 text-xs ${c.bonus.sem_voltar ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {c.bonus.estado === 'ativo'
                            ? `Bônus ${c.bonus.plano_nome} até ${formatarDia(c.bonus.ate)} · pago: ${c.plano_pago_nome}`
                            : `Bônus ${c.bonus.plano_nome} terminou em ${formatarDia(c.bonus.ate)}${c.bonus.sem_voltar ? ': o plano ainda não voltou na tabela' : ''}`}
                        </p>
                      )}
                      {!c.bonus && c.bonus_usado && <p className="mt-1 text-xs text-muted-foreground">Bônus já usado</p>}
                      </>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {c.assinatura && (
                      <>
                        <p>{c.assinatura.sem_prazo ? '—' : formatarDia(c.vencimento)}</p>
                        <Badge variant={c.assinatura.estado === 'ativa' ? 'secondary' : 'destructive'}>{rotuloEstadoAssinatura(c.assinatura.estado, c.assinatura.sem_prazo)}</Badge>
                      </>
                    )}
                  </td>
                  <td className="min-w-44 py-2.5 pr-3 text-xs text-muted-foreground">
                    {c.uso ? (
                      <>
                        <p>
                          {c.uso.grupos} {c.uso.grupos === 1 ? 'grupo' : 'grupos'} · {c.uso.disparos_30d} posts em 30 dias
                        </p>
                        <p>WhatsApp {c.uso.whatsapp_conectado ? 'conectado' : 'não conectado'}</p>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5">
                    <div className="mb-1.5">
                      <Button variant="outline" size="sm" onClick={() => setFicha(c)}>
                        <NotebookPen /> Ficha
                      </Button>
                    </div>
                    {!c.administrador && (
                      <div className="flex gap-1.5">
                        {c.plano !== 'cortesia' && c.plano !== 'owner' && (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setAjustar(c)}>
                            Vencimento
                          </Button>
                        )}
                        {!c.bonus && !c.bonus_usado && c.plano !== 'cortesia' && c.plano !== 'owner' && (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setDarBonus(c)}>
                            <Gift /> Bônus
                          </Button>
                        )}
                        {c.suspensa ? (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => void alternarSuspensao(c, false)}>
                            <RotateCcw /> Reativar
                          </Button>
                        ) : (
                          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setSuspender(c)}>
                            <Ban /> Suspender
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" className="text-destructive" disabled={ocupado} onClick={() => setExcluir(c)}>
                          <Trash2 /> Excluir
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
      <AjusteVencimento conta={ajustar} aoFechar={() => setAjustar(null)} aoSalvar={aoMudar} />
      <FichaCliente conta={ficha} aoFechar={() => setFicha(null)} aoSalvar={aoMudar} />
      <ConcederBonus conta={darBonus} aoFechar={() => setDarBonus(null)} aoSalvar={aoMudar} />
      <Confirmar
        aberto={pendente !== null}
        titulo="Trocar o plano?"
        texto={
          pendente && (
            <>
              A conta de <strong>{pendente.conta.email ?? pendente.conta.nome}</strong> vai de <strong>{pendente.conta.plano_nome}</strong> para{' '}
              <strong>{nomePlano(pendente.plano)}</strong>.
              {pendente.conta.bonus && (
                <>
                  {' '}
                  <strong>Isto encerra o bônus</strong> (que já conta como usado).
                </>
              )}
            </>
          )
        }
        rotuloConfirmar="Trocar plano"
        ocupado={ocupado}
        aoConfirmar={() => void trocar()}
        aoCancelar={() => setPendente(null)}
      />
      <Confirmar
        aberto={suspender !== null}
        titulo="Suspender a conta?"
        texto={
          suspender && (
            <div className="space-y-3">
              <p>
                <strong>{suspender.email ?? suspender.nome}</strong> deixa de usar o painel e as automações dela param. Os dados ficam; dá para reativar
                depois.
              </p>
              <div className="space-y-1">
                <Label htmlFor="adm-motivo">Motivo (opcional, só você vê)</Label>
                <Input id="adm-motivo" value={motivo} maxLength={MOTIVO_SUSPENSAO_MAX} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: falta de pagamento" />
              </div>
            </div>
          )
        }
        rotuloConfirmar="Suspender"
        ocupado={ocupado}
        aoConfirmar={() => suspender && void alternarSuspensao(suspender, true)}
        aoCancelar={() => {
          setSuspender(null);
          setMotivo('');
        }}
      />
      <Confirmar
        aberto={excluir !== null}
        titulo="Excluir a conta para sempre?"
        texto={
          excluir && (
            <div className="space-y-3">
              <p>
                Apaga a conta de <strong>{excluir.email ?? excluir.nome}</strong> e tudo dela: grupos, fila, histórico, lojas, canais, links, o login e a conexão do WhatsApp no servidor.{' '}
                <strong className="text-destructive">Não dá para desfazer.</strong> Se a ideia é só parar, use Suspender.
              </p>
              {excluir.email ? (
                <div className="space-y-1">
                  <Label htmlFor="adm-confirma">
                    Para confirmar, digite <span className="font-mono">{excluir.email}</span>
                  </Label>
                  <Input id="adm-confirma" value={digitado} autoComplete="off" onChange={(e) => setDigitado(e.target.value)} />
                </div>
              ) : (
                <p className="text-destructive">O e-mail desta conta não foi encontrado: exclua pelo Supabase.</p>
              )}
            </div>
          )
        }
        rotuloConfirmar="Excluir para sempre"
        ocupado={ocupado}
        podeConfirmar={!!excluir && confirmaExclusao(digitado, excluir.email)}
        aoConfirmar={() => void confirmarExclusao()}
        aoCancelar={() => {
          setExcluir(null);
          setDigitado('');
        }}
      />
    </Card>
  );
}

/** Ajustar o vencimento à mão (conta que pagou por fora, cortesia de dias, correção). Vazio = sem prazo. */
function AjusteVencimento({ conta, aoFechar, aoSalvar }: { conta: ContaAdmin | null; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [data, setData] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => {
    setData(conta?.vencimento ?? '');
    setFalha(null);
  }, [conta]);

  async function salvar() {
    if (!conta) return;
    const vencimento = data.trim() === '' ? null : data.trim();
    // Mesma conferência do servidor (core); o servidor confere de novo.
    const v = validarAjusteVencimento({ vencimento }, Date.now());
    if (!v.ok) return setFalha(v.erro);
    setOcupado(true);
    const r = await chamarWorker(`/admin/contas/${conta.id}/vencimento`, { vencimento: v.valor.vencimento });
    setOcupado(false);
    if (!r.ok) return setFalha(r.erro);
    aoFechar();
    await aoSalvar();
  }

  return (
    <Dialog aberto={conta !== null} aoFechar={aoFechar} titulo="Ajustar o vencimento">
      {conta && (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Conta de <strong className="text-foreground">{conta.email ?? conta.nome}</strong>. Hoje: {conta.assinatura?.sem_prazo ? 'sem prazo' : formatarDia(conta.vencimento)}. Depois da data há 7 dias de carência e então o bloqueio.
          </p>
          <div className="space-y-1">
            <Label htmlFor="adm-venc">Último dia do plano (deixe vazio para tirar o prazo)</Label>
            <Input id="adm-venc" type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          {falha && <p className="text-destructive">{falha}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={ocupado}>
              Cancelar
            </Button>
            <Button variant="brand" onClick={() => void salvar()} disabled={ocupado}>
              {ocupado && <Loader2 className="animate-spin" />} Salvar
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Presente de dias de um plano maior (concessão manual). Conta como bônus usado; não prorroga o vencimento. */
function ConcederBonus({ conta, aoFechar, aoSalvar }: { conta: ContaAdmin | null; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [plano, setPlano] = useState('premium');
  const [dias, setDias] = useState('15');
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => setFalha(null), [conta]);

  async function salvar() {
    if (!conta) return;
    setOcupado(true);
    const r = await chamarWorker(`/admin/contas/${conta.id}/bonus`, { plano, dias: Number(dias) });
    setOcupado(false);
    if (!r.ok) return setFalha(r.erro);
    aoFechar();
    await aoSalvar();
  }

  return (
    <Dialog aberto={conta !== null} aoFechar={aoFechar} titulo="Dar bônus de plano">
      {conta && (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Conta de <strong className="text-foreground">{conta.email ?? conta.nome}</strong> (plano {conta.plano_nome}). O bônus começa hoje, vale como o único bônus da conta, <strong>não prorroga o vencimento</strong> e depois a conta volta ao plano atual.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="adm-bonus-plano">Plano do bônus</Label>
              <Select id="adm-bonus-plano" value={plano} onChange={(e) => setPlano(e.target.value)}>
                <option value="profissional">Profissional</option>
                <option value="premium">Premium</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="adm-bonus-dias">Dias</Label>
              <Input id="adm-bonus-dias" type="number" inputMode="numeric" min={1} max={730} value={dias} onChange={(e) => setDias(e.target.value)} />
            </div>
          </div>
          {falha && <p className="text-destructive">{falha}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={ocupado}>
              Cancelar
            </Button>
            <Button variant="brand" onClick={() => void salvar()} disabled={ocupado}>
              {ocupado && <Loader2 className="animate-spin" />} Dar bônus
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const TITULO_TIPO: Record<string, string> = { licenca: 'Licença', plano: 'Plano', suspensao: 'Suspensão', bonus: 'Bônus', reembolso: 'Reembolso', vencimento: 'Vencimento', ficha: 'Ficha', conta: 'Conta', outro: 'Outro' };

/**
 * Ficha do cliente e histórico. A ficha (nome, WhatsApp, e-mail de contato, origem, observações) é dado pessoal e só existe
 * aqui: o cliente nunca a vê. O histórico vem do registro de administração desta conta.
 */
function FichaCliente({ conta, aoFechar, aoSalvar }: { conta: ContaAdmin | null; aoFechar: () => void; aoSalvar: () => Promise<void> }) {
  const [form, setForm] = useState({ nome: '', whatsapp: '', email_contato: '', origem: '', notas: '' });
  const [historico, setHistorico] = useState<EntradaHistoricoAdmin[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    setFalha(null);
    setSalvo(false);
    setHistorico(null);
    if (!conta) return;
    let vivo = true;
    setCarregando(true);
    void chamarWorker<{ ficha: ContaAdmin['ficha']; historico: EntradaHistoricoAdmin[] }>(`/admin/contas/${conta.id}`, undefined, 'GET').then((r) => {
      if (!vivo) return;
      setCarregando(false);
      if (!r.ok) return setFalha(r.erro);
      setForm({ nome: r.ficha?.nome ?? '', whatsapp: r.ficha?.whatsapp ?? '', email_contato: r.ficha?.email_contato ?? '', origem: r.ficha?.origem ?? '', notas: r.ficha?.notas ?? '' });
      setHistorico(r.historico);
    });
    return () => {
      vivo = false;
    };
  }, [conta]);

  async function salvar() {
    if (!conta) return;
    setOcupado(true);
    setFalha(null);
    setSalvo(false);
    const r = await chamarWorker(`/admin/contas/${conta.id}/ficha`, form);
    setOcupado(false);
    if (!r.ok) return setFalha(r.erro);
    setSalvo(true);
    await aoSalvar();
  }

  const campo = (id: keyof typeof form, rotulo: string, extra?: { max?: number; placeholder?: string }) => (
    <div className="space-y-1">
      <Label htmlFor={`ficha-${id}`}>{rotulo}</Label>
      <Input id={`ficha-${id}`} value={form[id]} maxLength={extra?.max} placeholder={extra?.placeholder} autoComplete="off" onChange={(e) => setForm({ ...form, [id]: e.target.value })} />
    </div>
  );

  return (
    <Dialog aberto={conta !== null} aoFechar={aoFechar} titulo="Ficha do cliente">
      {conta && (
        <div className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            Conta de <strong className="text-foreground">{conta.email ?? conta.nome}</strong>. A ficha é <strong>só sua</strong>: o cliente nunca a vê. São dados pessoais (finalidade: controle de acesso, suporte e reembolso).
          </p>
          {carregando && <Loader2 className="animate-spin" aria-label="Carregando" />}
          <div className="grid gap-3 sm:grid-cols-2">
            {campo('nome', 'Nome', { max: 120 })}
            {campo('whatsapp', 'WhatsApp', { placeholder: '(24) 99999-9999' })}
            {campo('email_contato', 'E-mail de contato (opcional)', { max: 254 })}
            {campo('origem', 'Origem da venda', { max: 80, placeholder: 'Ex.: indicação, anúncio' })}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ficha-notas">Observações</Label>
            <textarea
              id="ficha-notas"
              className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={form.notas}
              maxLength={2000}
              onChange={(e) => setForm({ ...form, notas: e.target.value })}
            />
          </div>
          {falha && <p className="text-destructive">{falha}</p>}
          {salvo && (
            <p role="status" className="text-success">
              Ficha salva.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={aoFechar} disabled={ocupado}>
              Fechar
            </Button>
            <Button variant="brand" onClick={() => void salvar()} disabled={ocupado || carregando}>
              {ocupado && <Loader2 className="animate-spin" />} Salvar ficha
            </Button>
          </div>
          <div>
            <h3 className="mb-2 font-medium">Histórico</h3>
            {historico === null ? null : historico.length === 0 ? (
              <p className="text-muted-foreground">Nada registrado ainda para esta conta.</p>
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {historico.map((h, i) => (
                  <li key={`${h.quando}-${i}`} className="rounded-md border px-3 py-2">
                    <p className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{TITULO_TIPO[h.tipo] ?? h.tipo}</Badge>
                      <span className="font-medium">{h.titulo}</span>
                      <span className="text-xs text-muted-foreground">{formatarDataHora(h.quando)}</span>
                    </p>
                    {h.detalhe && <p className="mt-0.5 text-muted-foreground">{h.detalhe}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
