import { Gift, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';

/**
 * Bônus promocional: faixa fixa enquanto dura ("Premium promocional até DD/MM. Depois volta para o Básico.") e, nos últimos 7 dias,
 * o aviso reforçado com o que a conta perde ao voltar. Os textos e as datas vêm prontos do worker (regra e testes no core).
 */
export function FaixaBonus() {
  const { assinatura } = useAuth();
  const bonus = assinatura?.bonus;
  if (!bonus) return null;
  return (
    <div className="mb-6 space-y-3">
      <div role="status" className="flex items-start gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm">
        <Gift className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0 flex-1">{bonus.texto_faixa}</p>
      </div>
      {bonus.aviso && (
        <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{bonus.aviso.titulo}</p>
              <p className="mt-1">{bonus.aviso.texto}</p>
              {bonus.aviso.perdas.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 pl-5">
                  {bonus.aviso.perdas.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
