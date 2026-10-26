export function GraficoSeteDias({ serie, unidade }: { serie: { dia: string; rotulo: string; total: number }[]; unidade: string }) {
  const maximo = Math.max(1, ...serie.map((p) => p.total));
  return (
    <div className="flex h-44 items-end gap-2" role="img" aria-label={`${unidade} por dia: ${serie.map((p) => `${p.rotulo} ${p.total}`).join(', ')}`}>
      {serie.map((p) => (
        <div key={p.dia} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-xs font-medium tabular-nums">{p.total}</span>
          <div className="w-full rounded-t bg-primary" style={{ height: `${(p.total / maximo) * 100}%`, minHeight: p.total > 0 ? 4 : 2, opacity: p.total > 0 ? 1 : 0.25 }} />
          <span className="text-[11px] text-muted-foreground">{p.rotulo}</span>
        </div>
      ))}
    </div>
  );
}
