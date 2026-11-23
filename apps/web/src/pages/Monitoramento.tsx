import {
  achadosMonitoramento,
  baseInicial,
  PERIODOS_MONITORAMENTO,
  type ResumoMonitoramento,
} from "@intelligentflow/core";
import {
  Loader2,
  LogIn,
  LogOut,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Bloqueado } from "@/components/Bloqueado";
import { Carregando } from "@/components/Carregando";
import { Diagnostico } from "@/components/CampanhaVisao";
import { EmptyState } from "@/components/EmptyState";
import {
  Anel,
  GraficoFluxo,
  GraficoParticipantes,
} from "@/components/MonitoramentoVisao";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { chamarWorker, workerNaoConfigurado } from "@/lib/worker";

interface Grupo {
  id: string;
  name: string | null;
  participants: number | null;
  active: boolean;
}

type Resumo = ResumoMonitoramento & { eventosTruncados: boolean };
interface Resposta {
  grupos: Grupo[];
  destination_id: string | null;
  resumo: Resumo | null;
  /** Worker novo: 7 e 30 dias numa resposta só. Worker antigo não manda, e a tela busca por período. */
  resumos?: Record<string, Resumo>;
}

const pct = (v: number | null) =>
  v === null
    ? "—"
    : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

/** Número grande de um cartão, com o que ele quer dizer logo abaixo. */
function Cartao({
  icone: Icone,
  rotulo,
  valor,
  nota,
  tom,
}: {
  icone: typeof Users;
  rotulo: string;
  valor: string | number;
  nota: string;
  tom?: "bom" | "ruim";
}) {
  return (
    <Card className="gap-1 p-4">
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{rotulo}</span>
        <Icone className="size-4" />
      </div>
      <div
        className={
          tom === "bom"
            ? "text-3xl font-bold tabular-nums text-success"
            : tom === "ruim"
              ? "text-3xl font-bold tabular-nums text-destructive"
              : "text-3xl font-bold tabular-nums"
        }
      >
        {valor}
      </div>
      <div className="text-xs text-muted-foreground">{nota}</div>
    </Card>
  );
}

function Conteudo() {
  const [dias, setDias] = useState<number>(7);
  const [grupoId, setGrupoId] = useState<string | null>(null);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [buscando, setBuscando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Resumo do período pedido, se já está na mão: da resposta nova (`resumos`) ou do período que veio na antiga (`resumo`).
  const doGrupoCerto =
    dados !== null && (grupoId === null || grupoId === dados.destination_id);
  const resumoAtual: Resumo | null =
    !doGrupoCerto || !dados
      ? null
      : (dados.resumos?.[String(dias)] ??
        (dados.resumo?.dias === dias ? dados.resumo : null));

  useEffect(() => {
    if (resumoAtual !== null) return; // já temos: trocar de 7 para 30 dias não volta ao servidor
    let vivo = true;
    setBuscando(true);
    chamarWorker<Resposta>("/monitoramento/resumo", {
      destination_id: grupoId ?? undefined,
      dias,
    }).then((r) => {
      if (!vivo) return;
      if (!r.ok) setErro(r.erro);
      else {
        setErro(null);
        setDados(r);
      }
      setBuscando(false);
    });
    return () => {
      vivo = false;
    };
  }, [grupoId, dias, resumoAtual === null]);
  useEffect(() => {
    if (resumoAtual !== null) setBuscando(false);
  }, [resumoAtual]);

  if (workerNaoConfigurado)
    return (
      <p className="text-sm text-destructive">
        O endereço do worker (VITE_WORKER_URL) não está configurado no painel.
      </p>
    );
  if (!dados && buscando) return <Carregando />;
  if (erro && !dados)
    return (
      <p className="text-sm text-destructive">
        Não foi possível carregar: {erro}
      </p>
    );
  if (!dados || dados.grupos.length === 0 || !dados.resumo) {
    return (
      <EmptyState
        icone={TrendingUp}
        titulo="Nenhum grupo de WhatsApp ainda. Adicione um grupo em Grupos (por link de convite) para acompanhar entradas e saídas."
      />
    );
  }

  const desatualizado = resumoAtual === null;
  const r = resumoAtual ?? dados.resumo;
  const semMovimento = r.entradas === 0 && r.saidas === 0;
  const inicio = baseInicial(r);
  const evasaoMaiorQueBase = inicio !== null && inicio > 0 && r.saidas > inicio;
  const achados = achadosMonitoramento(r);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1 space-y-1.5 sm:max-w-sm">
          <Label htmlFor="mon-grupo">Grupo</Label>
          <Select
            id="mon-grupo"
            value={grupoId ?? dados.destination_id ?? ""}
            onChange={(e) => setGrupoId(e.target.value)}
          >
            {dados.grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name ?? "Grupo sem nome"}
                {g.active ? "" : " (inativo)"}
              </option>
            ))}
          </Select>
        </div>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Período"
        >
          {PERIODOS_MONITORAMENTO.map((d) => (
            <Button
              key={d}
              size="sm"
              variant={dias === d ? "brand" : "outline"}
              aria-pressed={dias === d}
              onClick={() => setDias(d)}
            >
              {d} dias
            </Button>
          ))}
          {desatualizado && (
            <Loader2
              className="ml-2 size-4 animate-spin text-muted-foreground"
              aria-label="Atualizando"
            />
          )}
        </div>
      </div>

      <div
        className={
          desatualizado
            ? "space-y-6 opacity-60 transition-opacity"
            : "space-y-6 transition-opacity"
        }
        aria-busy={desatualizado}
      >
        <section aria-labelledby="mon-melhorar" className="space-y-2">
          <h3 id="mon-melhorar" className="text-sm font-medium">
            O que olhar primeiro
          </h3>
          <Diagnostico achados={achados} />
        </section>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Cartao
            icone={Users}
            rotulo="Participantes agora"
            valor={r.participantes ?? "—"}
            nota="pessoas no grupo hoje"
          />
          <Cartao
            icone={LogIn}
            rotulo={`Entraram (${r.dias} dias)`}
            valor={r.entradas}
            nota="pessoas que entraram"
          />
          <Cartao
            icone={LogOut}
            rotulo={`Saíram (${r.dias} dias)`}
            valor={r.saidas}
            nota="pessoas que saíram"
          />
          <Cartao
            icone={r.saldo < 0 ? TrendingDown : TrendingUp}
            rotulo="Crescimento"
            valor={r.saldo > 0 ? `+${r.saldo}` : r.saldo}
            nota={
              r.saldo > 0
                ? "o grupo cresceu"
                : r.saldo < 0
                  ? "o grupo encolheu"
                  : "o grupo ficou do mesmo tamanho"
            }
            tom={r.saldo > 0 ? "bom" : r.saldo < 0 ? "ruim" : undefined}
          />
        </div>

        <Card className="space-y-3 p-4">
          <div>
            <h3 className="text-sm font-medium">
              Quem entrou e quem saiu, dia a dia
            </h3>
            <p className="text-xs text-muted-foreground">
              Verde para cima: entraram. Vermelho para baixo: saíram. A escala é
              igual nos dois lados.
            </p>
          </div>
          <GraficoFluxo serie={r.serie} />
          {semMovimento && (
            <p className="text-sm text-muted-foreground">
              Nenhuma entrada ou saída registrada neste período.
            </p>
          )}
          {r.eventosTruncados && (
            <p className="text-xs text-warning">
              Muitos eventos: o cálculo usou só os 20 mil mais recentes.
            </p>
          )}
        </Card>

        <Card className="space-y-3 p-4">
          <div>
            <h3 className="text-sm font-medium">Tamanho do grupo</h3>
            <p className="text-xs text-muted-foreground">
              Quantas pessoas estavam no grupo em cada dia.
            </p>
          </div>
          <GraficoParticipantes serie={r.serie} />
        </Card>

        <Card className="space-y-4 p-4">
          <div>
            <h3 className="text-sm font-medium">Quem entra, fica?</h3>
            <p className="text-xs text-muted-foreground">
              De cada 100 pessoas que entram, quantas continuam no grupo depois
              de 7 e de 30 dias.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Anel
              valor={r.retencaoD7?.taxa ?? null}
              base={r.retencaoD7?.base ?? null}
              titulo="Depois de 7 dias"
              ajuda="dos novos membros continuam no grupo"
            />
            <Anel
              valor={r.retencaoD30?.taxa ?? null}
              base={r.retencaoD30?.base ?? null}
              titulo="Depois de 30 dias"
              ajuda="dos novos membros continuam no grupo"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Evasão do período: <strong>{pct(r.evasao)}</strong>
            {evasaoMaiorQueBase
              ? " (a conta trava em 100%: saíram mais pessoas do que o grupo tinha no começo, então muita gente que entrou também saiu)"
              : " (saídas divididas pelo tamanho do grupo no começo do período)"}
            .
          </p>
        </Card>
      </div>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          A contagem começa quando o monitoramento foi ligado: entradas e saídas
          anteriores não aparecem. O número do bot precisa estar no grupo (não
          precisa ser admin). Participantes é atualizado de hora em hora. A
          retenção é aproximada: o WhatsApp às vezes identifica a mesma pessoa
          de jeitos diferentes.
        </p>
        <p>
          Guardamos só um código de cada participante, nunca o número. Grupos
          são os mesmos de{" "}
          <Link to="/grupos" className="underline">
            Grupos
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

export function Monitoramento() {
  return (
    <>
      <PageHeader
        ajuda="monitoramento"
        titulo="Monitoramento"
        subtitulo="Acompanhe entradas, saídas, evasão, retenção e crescimento dos grupos."
      />
      <Bloqueado recurso="monitoramento">
        <Conteudo />
      </Bloqueado>
    </>
  );
}
