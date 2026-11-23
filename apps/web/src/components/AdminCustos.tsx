import { calcularCusto, custoPorConta, formatarCentavos, PARAMS_CUSTO_PADRAO, type ParamsCusto } from '@intelligentflow/core';
import { Server, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const CHAVE = 'if-admin-custos-v1';

/** Lê os valores salvos neste navegador; qualquer erro (storage bloqueado, JSON quebrado) volta ao padrão. */
function lerSalvo(): ParamsCusto {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return PARAMS_CUSTO_PADRAO;
    const v = JSON.parse(bruto) as ParamsCusto;
    return v && Array.isArray(v.planos) && v.planos.length > 0 ? { ...PARAMS_CUSTO_PADRAO, ...v } : PARAMS_CUSTO_PADRAO;
  } catch {
    return PARAMS_CUSTO_PADRAO;
  }
}

function salvar(p: ParamsCusto) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(p));
  } catch {
    /* sem storage: os valores valem só nesta visita */
  }
}

const reais = (c: number) => formatarCentavos(c);
const num1 = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Campo numérico: guarda o texto digitado e só repassa número válido (vírgula ou ponto). */
function Campo({ rotulo, valor, aoMudar, sufixo, dica, vazioOk }: { rotulo: string; valor: number | null; aoMudar: (n: number | null) => void; sufixo?: string; dica?: string; vazioOk?: boolean }) {
  const [texto, setTexto] = useState(valor === null ? '' : String(valor).replace('.', ','));
  return (
    <div className="space-y-1">
      <Label className="text-xs">{rotulo}</Label>
      <div className="flex items-center gap-2">
        <Input
          inputMode="decimal"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            const t = e.target.value.trim().replace(',', '.');
            if (t === '') return vazioOk ? aoMudar(null) : undefined;
            const n = Number(t);
            if (Number.isFinite(n) && n >= 0) aoMudar(n);
          }}
          className="h-8"
        />
        {sufixo && <span className="shrink-0 text-xs text-muted-foreground">{sufixo}</span>}
      </div>
      {dica && <p className="text-[11px] text-muted-foreground">{dica}</p>}
    </div>
  );
}

export function AdminCustos() {
  const [p, setP] = useState<ParamsCusto>(lerSalvo);
  const [versao, setVersao] = useState(0);
  const r = useMemo(() => calcularCusto(p), [p]);

  function mudar(parcial: Partial<ParamsCusto>) {
    const novo = { ...p, ...parcial };
    setP(novo);
    salvar(novo);
  }
  function mudarPlano(i: number, parcial: Partial<ParamsCusto['planos'][number]>) {
    mudar({ planos: p.planos.map((pl, j) => (j === i ? { ...pl, ...parcial } : pl)) });
  }

  const centavos = (n: number | null) => (n === null ? 0 : Math.round(n * 100));

  return (
    <Card data-testid="admin-custos">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Server className="size-4" /> Custos e capacidade
        </CardTitle>
        <CardDescription>
          Quanto custa manter o painel e quantas contas cabem. É uma estimativa para decidir preço de plano, não um relatório contábil. Os valores ficam salvos só neste navegador.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {r.antesDoImposto && (
          <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>Imposto não informado: as margens abaixo estão <strong>antes do imposto</strong>. Preencha a alíquota (campo "Imposto", mais abaixo) quando o regime estiver definido.</span>
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Resumo titulo="Custo fixo por mês" valor={reais(r.custoFixoCentavos)} nota="VPS + Supabase + Hostgator" />
          <Resumo titulo="Contas para pagar o custo" valor={r.contasParaEquilibrio === null ? 'não fecha' : String(r.contasParaEquilibrio)} nota={`líquido médio ${reais(r.liquidoMedioCentavos)} por conta`} alerta={r.equilibrioAcimaDaCapacidade || r.contasParaEquilibrio === null} />
          <Resumo titulo="Teto teórico de contas (mix)" valor={String(r.contasNoMix)} nota="média do dia, sem contar a fila no horário de pico" />
          <Resumo titulo="Sobra no teto teórico" valor={reais(r.lucroNoLimiteCentavos)} nota={r.custoPorContaNoLimiteCentavos === null ? '' : `custo de ${reais(r.custoPorContaNoLimiteCentavos)} por conta`} alerta={r.lucroNoLimiteCentavos < 0} />
        </div>
        {r.equilibrioAcimaDaCapacidade && (
          <p className="text-sm text-destructive">Com estes valores o equilíbrio ({r.contasParaEquilibrio} contas) passa do que cabe ({r.contasNoMix}). Só fecha com mais capacidade ou preço maior.</p>
        )}
        <p className="text-xs text-muted-foreground">
          O teto teórico supõe as rodadas espalhadas pelo dia. Na prática várias automações começam no mesmo minuto e formam fila. Até o teste de carga, conte com cerca de metade desse número.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Plano</th>
                <th className="py-2 pr-3 font-medium">Preço</th>
                <th className="py-2 pr-3 font-medium">Líquido por venda</th>
                <th className="py-2 pr-3 font-medium">Horas por conta/dia</th>
                <th className="py-2 pr-3 font-medium">Cabem (só este plano)</th>
              </tr>
            </thead>
            <tbody>
              {r.planos.map((pl, i) => (
                <tr key={pl.id} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-medium">{pl.nome}</td>
                  <td className="whitespace-nowrap py-2 pr-3">{reais(p.planos[i]!.precoCentavos)}</td>
                  <td className="whitespace-nowrap py-2 pr-3">{reais(pl.liquidoCentavos)}</td>
                  <td className="py-2 pr-3">{num1(pl.horasPorConta)}</td>
                  <td className="py-2 pr-3">{pl.contasSoDestePlano}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Custo da infraestrutura por conta, conforme o número de contas</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {[2, 5, 10, 20].map((n) => (
                  <th key={n} className="py-2 pr-3 font-medium">
                    {n} contas
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {[2, 5, 10, 20].map((n) => (
                  <td key={n} className="whitespace-nowrap py-2 pr-3">
                    {reais(custoPorConta(r.custoFixoCentavos, n) ?? 0)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        <details key={versao} className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">Ajustar valores</summary>
          <div className="mt-3 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Campo rotulo="Cotação do dólar" valor={p.cotacaoDolar} aoMudar={(n) => mudar({ cotacaoDolar: n ?? 0 })} sufixo="R$" dica="Atualize na mão; o cartão ainda soma IOF." />
              <Campo rotulo="Supabase" valor={p.supabaseUsd} aoMudar={(n) => mudar({ supabaseUsd: n ?? 0 })} sufixo="US$/mês" />
              <Campo rotulo="VPS Hostinger" valor={p.vpsCentavos / 100} aoMudar={(n) => mudar({ vpsCentavos: centavos(n) })} sufixo="R$/mês" dica="R$ 1.919,88 ÷ 12 meses." />
              <Campo rotulo="Hostgator" valor={p.hostgatorCentavos / 100} aoMudar={(n) => mudar({ hostgatorCentavos: centavos(n) })} sufixo="R$/mês" dica="Confirme na fatura." />
              <Campo rotulo="Outros custos" valor={p.outrosCentavos / 100} aoMudar={(n) => mudar({ outrosCentavos: centavos(n) })} sufixo="R$/mês" />
              <Campo rotulo="Taxa Kiwify" valor={p.kiwifyPercent} aoMudar={(n) => mudar({ kiwifyPercent: n ?? 0 })} sufixo="%" />
              <Campo rotulo="Taxa fixa Kiwify" valor={p.kiwifyFixaCentavos / 100} aoMudar={(n) => mudar({ kiwifyFixaCentavos: centavos(n) })} sufixo="R$/venda" />
              <Campo rotulo="Imposto" valor={p.impostoPercent} aoMudar={(n) => mudar({ impostoPercent: n })} sufixo="% do preço" vazioOk dica="Vazio = ainda não definido." />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Campo rotulo="Rodadas ao mesmo tempo" valor={p.rodadasSimultaneas} aoMudar={(n) => mudar({ rodadasSimultaneas: n ?? 0 })} dica="Hoje o worker roda 4." />
              <Campo rotulo="Aproveitamento" valor={Math.round(p.aproveitamento * 100)} aoMudar={(n) => mudar({ aproveitamento: Math.min(100, n ?? 0) / 100 })} sufixo="%" dica="Parte do tempo realmente usável." />
              <Campo rotulo="Horas/dia, conta de 3 grupos" valor={p.horasBasePorDia} aoMudar={(n) => mudar({ horasBasePorDia: n ?? 0 })} dica="Medido: 1,3 h (sua) e 0,47 h (Roberto)." />
              <Campo rotulo="Horas a mais por grupo extra" valor={p.horasPorGrupoExtra} aoMudar={(n) => mudar({ horasPorGrupoExtra: n ?? 0 })} dica="Estimativa para cima, não medida." />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {p.planos.map((pl, i) => (
                <div key={pl.id} className="space-y-2 rounded-md border p-3">
                  <p className="text-sm font-medium">{pl.nome}</p>
                  <Campo rotulo="Preço" valor={pl.precoCentavos / 100} aoMudar={(n) => mudarPlano(i, { precoCentavos: centavos(n) })} sufixo="R$" />
                  <Campo rotulo="Máximo de grupos" valor={pl.maxGrupos} aoMudar={(n) => mudarPlano(i, { maxGrupos: Math.round(n ?? 0) })} />
                  <Campo rotulo="Fatia do mix" valor={pl.fatiaMix} aoMudar={(n) => mudarPlano(i, { fatiaMix: n ?? 0 })} sufixo="%" />
                </div>
              ))}
            </div>
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => {
                setP(PARAMS_CUSTO_PADRAO);
                salvar(PARAMS_CUSTO_PADRAO);
                setVersao((v) => v + 1);
              }}>
              Voltar aos valores padrão
            </button>
          </div>
        </details>

        <p className="text-xs text-muted-foreground">
          Limite da capacidade: as rodadas simultâneas do worker. Em 23/11/2026 o painel usava ~340 MiB de memória e quase 0% de CPU na VPS; o limite de memória do contêiner da Evolution (768 MiB) pode apertar antes, e se ele for atingido o WhatsApp desconecta. Não inclui o n8n, que roda na mesma VPS.
        </p>
      </CardContent>
    </Card>
  );
}

function Resumo({ titulo, valor, nota, alerta }: { titulo: string; valor: string; nota?: string; alerta?: boolean }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className={`mt-1 text-xl font-semibold ${alerta ? 'text-destructive' : ''}`}>{valor}</p>
      {nota && <p className="mt-0.5 text-[11px] text-muted-foreground">{nota}</p>}
    </div>
  );
}
