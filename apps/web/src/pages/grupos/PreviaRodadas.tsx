import { automacaoNova, modoAgenda, previaRodadas, type ConfigAgenda } from '@intelligentflow/core';
import { supabase } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';

/**
 * "Próximas rodadas: 08h, 11h, 14h…" ao lado dos horários do grupo. Usa a automação do grupo (intervalo e janela);
 * sem automação ainda, os padrões (3h, 08:00–22:00). Mesma função do agendador do worker (packages/core/agenda).
 */
export function PreviaRodadas({ grupoId, horas }: { grupoId: string | null; horas: number[] }) {
  const { dados: auto } = useConsulta(async () => {
    if (!grupoId) return null;
    const { data } = await supabase.from('automations').select('interval_min, window_start, window_end').eq('kind', 'grupo').eq('group_id', grupoId).maybeSingle();
    return data as { interval_min: number; window_start: string; window_end: string } | null;
  }, [grupoId]);
  const base = automacaoNova();
  const config: ConfigAgenda = {
    intervaloMin: auto?.interval_min ?? base.interval_min,
    janelaInicio: auto?.window_start ?? base.window_start,
    janelaFim: auto?.window_end ?? base.window_end,
    horasGrupo: horas,
  };
  const modo = modoAgenda(config);
  return (
    <div className="space-y-1 text-xs" data-testid="previa-rodadas">
      <p className="font-medium text-foreground">{previaRodadas(config, Date.now(), 5)}</p>
      <p className="text-muted-foreground">
        {modo.modo === 'horas'
          ? 'Os horários marcados mandam: o intervalo da automação é ignorado para este grupo.'
          : `Segue o intervalo da automação (${config.intervaloMin >= 60 ? `${config.intervaloMin / 60}h` : `${config.intervaloMin} min`}, janela ${config.janelaInicio.slice(0, 5)}–${config.janelaFim.slice(0, 5)}${auto ? '' : ', padrão'}).`}
        {modo.modo === 'intervalo' && modo.horasForaDaJanela && ' Atenção: nenhuma hora marcada cai dentro da janela; por isso vale o intervalo.'}
      </p>
    </div>
  );
}
