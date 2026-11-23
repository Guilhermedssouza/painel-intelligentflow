import type { PontoMonitoramento } from "@intelligentflow/core";
import { useEffect, useRef, useState } from "react";

const pt = (n: number) => n.toLocaleString("pt-BR");

/** Largura real do espaço do gráfico: o desenho é feito nesse tamanho, então o texto nunca encolhe no celular. */
function useLargura(
  inicial = 640,
): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ler = () =>
      setW(
        Math.max(
          260,
          Math.min(900, Math.round(el.getBoundingClientRect().width)),
        ),
      );
    ler();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(ler);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

/** De quanto em quanto tempo escrever a data no eixo, para caber no celular. */
const passoRotulo = (n: number) => (n <= 10 ? 1 : n <= 16 ? 2 : 5);

/**
 * Quem entrou e quem saiu, dia a dia: entradas ACIMA da linha (verde), saídas ABAIXO (vermelho).
 * A escala é a mesma para os dois lados, então dá para comparar no olho.
 */
export function GraficoFluxo({ serie }: { serie: PontoMonitoramento[] }) {
  const [ref, W] = useLargura();
  const H = 230;
  const m = { t: 14, r: 22, b: 26, l: 30 };
  const meio = m.t + (H - m.t - m.b) / 2;
  const alto = (H - m.t - m.b) / 2 - 4;
  const max = Math.max(1, ...serie.map((p) => Math.max(p.entradas, p.saidas)));
  const larg = (W - m.l - m.r) / serie.length;
  const bw = Math.min(26, larg * 0.62);
  const passo = passoRotulo(serie.length);
  const mostrarNumero = serie.length <= 10;
  const resumo = serie
    .map((p) => `${p.rotulo}: ${p.entradas} entraram, ${p.saidas} saíram`)
    .join("; ");
  return (
    <div data-testid="grafico-fluxo">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-success" /> Entraram (acima da
          linha)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-destructive" /> Saíram (abaixo
          da linha)
        </span>
      </div>
      <div ref={ref} className="w-full">
        <svg
          width={W}
          height={H}
          className="block"
          role="img"
          aria-label={`Entradas e saídas por dia. ${resumo}`}
        >
          {[1, 0.5].map((f) => (
            <g key={f}>
              <line
                x1={m.l}
                x2={W - m.r}
                y1={meio - alto * f}
                y2={meio - alto * f}
                className="stroke-border"
                strokeDasharray="3 4"
              />
              <line
                x1={m.l}
                x2={W - m.r}
                y1={meio + alto * f}
                y2={meio + alto * f}
                className="stroke-border"
                strokeDasharray="3 4"
              />
            </g>
          ))}
          <text
            x={m.l - 6}
            y={meio - alto + 4}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {pt(max)}
          </text>
          <text
            x={m.l - 6}
            y={meio + 4}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            0
          </text>
          <text
            x={m.l - 6}
            y={meio + alto + 4}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {pt(max)}
          </text>
          {serie.map((p, i) => {
            const x = m.l + larg * i + (larg - bw) / 2;
            const he = (p.entradas / max) * alto;
            const hs = (p.saidas / max) * alto;
            return (
              <g key={p.dia}>
                <title>{`${p.rotulo}: ${p.entradas} entraram, ${p.saidas} saíram`}</title>
                <rect
                  x={x}
                  y={meio - he}
                  width={bw}
                  height={he}
                  rx={3}
                  className="fill-success"
                  opacity={p.entradas > 0 ? 1 : 0}
                />
                <rect
                  x={x}
                  y={meio}
                  width={bw}
                  height={hs}
                  rx={3}
                  className="fill-destructive"
                  opacity={p.saidas > 0 ? 1 : 0}
                />
                {mostrarNumero && p.entradas > 0 && (
                  <text
                    x={x + bw / 2}
                    y={meio - he - 4}
                    textAnchor="middle"
                    className="fill-foreground text-[10px] font-semibold"
                  >
                    {p.entradas}
                  </text>
                )}
                {mostrarNumero && p.saidas > 0 && (
                  <text
                    x={x + bw / 2}
                    y={meio + hs + 11}
                    textAnchor="middle"
                    className="fill-foreground text-[10px] font-semibold"
                  >
                    {p.saidas}
                  </text>
                )}
                {(serie.length - 1 - i) % passo === 0 && (
                  <text
                    x={x + bw / 2}
                    y={H - 8}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[10px]"
                  >
                    {p.rotulo}
                  </text>
                )}
              </g>
            );
          })}
          <line
            x1={m.l}
            x2={W - m.r}
            y1={meio}
            y2={meio}
            className="stroke-muted-foreground"
            strokeWidth={1.2}
          />
        </svg>
      </div>
    </div>
  );
}

/** Tamanho do grupo ao longo do período, com a escala ajustada ao intervalo (não começa no zero, senão vira uma linha reta). */
export function GraficoParticipantes({
  serie,
}: {
  serie: PontoMonitoramento[];
}) {
  const [ref, W] = useLargura();
  const pts = serie
    .map((p, i) => ({ i, v: p.participantes, rotulo: p.rotulo }))
    .filter((p): p is { i: number; v: number; rotulo: string } => p.v !== null);
  if (pts.length < 2)
    return (
      <p className="text-sm text-muted-foreground">
        Ainda não há contagens suficientes para desenhar o tamanho do grupo.
      </p>
    );
  const H = 190;
  const m = { t: 16, r: 24, b: 24, l: 36 };
  const vmin = Math.min(...pts.map((p) => p.v));
  const vmax = Math.max(...pts.map((p) => p.v));
  const folga = Math.max(2, Math.ceil((vmax - vmin) * 0.25));
  const lo = Math.max(0, vmin - folga);
  const hi = vmax + folga;
  const x = (i: number) =>
    m.l + ((W - m.l - m.r) * i) / Math.max(1, serie.length - 1);
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));
  const linha = pts
    .map(
      (p, k) =>
        `${k === 0 ? "M" : "L"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`,
    )
    .join(" ");
  const area = `${linha} L${x(pts[pts.length - 1]!.i).toFixed(1)},${H - m.b} L${x(pts[0]!.i).toFixed(1)},${H - m.b} Z`;
  const primeiro = pts[0]!;
  const ultimo = pts[pts.length - 1]!;
  const passo = passoRotulo(serie.length);
  const dif = ultimo.v - primeiro.v;
  return (
    <div data-testid="grafico-participantes">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-3 text-sm">
        <span className="text-2xl font-bold tabular-nums">{pt(ultimo.v)}</span>
        <span className="text-muted-foreground">participantes hoje</span>
        <span
          className={
            dif > 0
              ? "text-success"
              : dif < 0
                ? "text-destructive"
                : "text-muted-foreground"
          }
        >
          {dif === 0
            ? "igual ao começo do período"
            : `${dif > 0 ? "+" : ""}${dif} desde ${primeiro.rotulo}`}
        </span>
      </div>
      <div ref={ref} className="w-full">
        <svg
          width={W}
          height={H}
          className="block"
          role="img"
          aria-label={`Participantes por dia, de ${primeiro.v} em ${primeiro.rotulo} a ${ultimo.v} em ${ultimo.rotulo}`}
        >
          <defs>
            <linearGradient id="mon-area" x1="0" x2="0" y1="0" y2="1">
              <stop
                offset="0%"
                stopColor="var(--brand-blue)"
                stopOpacity="0.35"
              />
              <stop
                offset="100%"
                stopColor="var(--brand-blue)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          {[hi, Math.round((hi + lo) / 2), lo].map((v) => (
            <g key={v}>
              <line
                x1={m.l}
                x2={W - m.r}
                y1={y(v)}
                y2={y(v)}
                className="stroke-border"
                strokeDasharray="3 4"
              />
              <text
                x={m.l - 6}
                y={y(v) + 4}
                textAnchor="end"
                className="fill-muted-foreground text-[10px]"
              >
                {pt(v)}
              </text>
            </g>
          ))}
          <path d={area} fill="url(#mon-area)" />
          <path
            d={linha}
            fill="none"
            stroke="var(--brand-blue)"
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {pts.length <= 31 &&
            pts.map((p) => (
              <circle
                key={p.i}
                cx={x(p.i)}
                cy={y(p.v)}
                r={p.i === ultimo.i ? 4.5 : 2.5}
                fill="var(--brand-blue)"
              >
                <title>{`${p.rotulo}: ${p.v} participantes`}</title>
              </circle>
            ))}
          {serie.map((p, i) =>
            (serie.length - 1 - i) % passo === 0 ? (
              <text
                key={p.dia}
                x={x(i)}
                y={H - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {p.rotulo}
              </text>
            ) : null,
          )}
        </svg>
      </div>
    </div>
  );
}

/** Anel de porcentagem: "de cada 100 que entram, quantos ficam". */
export function Anel({
  valor,
  titulo,
  base,
  ajuda,
}: {
  valor: number | null;
  titulo: string;
  base: number | null;
  ajuda: string;
}) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const v = valor === null ? 0 : Math.max(0, Math.min(1, valor));
  const tom =
    valor === null
      ? "stroke-muted-foreground"
      : v >= 0.7
        ? "stroke-success"
        : v >= 0.5
          ? "stroke-warning"
          : "stroke-destructive";
  return (
    <div className="flex items-center gap-3" data-testid="anel-retencao">
      <svg
        viewBox="0 0 88 88"
        className="size-20 shrink-0 -rotate-90"
        role="img"
        aria-label={`${titulo}: ${valor === null ? "sem dados" : `${Math.round(v * 100)}%`}`}
      >
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          strokeWidth="9"
          className="stroke-secondary"
        />
        {valor !== null && (
          <circle
            cx="44"
            cy="44"
            r={r}
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${c * v} ${c}`}
            className={tom}
          />
        )}
        <text
          x="44"
          y="44"
          textAnchor="middle"
          dominantBaseline="central"
          transform="rotate(90 44 44)"
          className="fill-foreground text-[17px] font-bold"
        >
          {valor === null ? "—" : `${Math.round(v * 100)}%`}
        </text>
      </svg>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{titulo}</p>
        <p className="text-xs text-muted-foreground">
          {valor === null ? "Ainda sem dados suficientes." : ajuda}
        </p>
        {base !== null && (
          <p className="text-xs text-muted-foreground">Base: {base} pessoas</p>
        )}
      </div>
    </div>
  );
}
