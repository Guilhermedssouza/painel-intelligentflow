import { formatarDia, textoCarencia } from '@intelligentflow/core';
import { Check, MessageCircle, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { CampoLicenca } from '@/components/CampoLicenca';
import { Button } from '@/components/ui/button';
import { SUPORTE } from '@/lib/suporte';

/** Faixa de carência: a assinatura venceu há até 7 dias e tudo ainda funciona. Some quando a situação deixa de ser carência. */
export function FaixaAssinatura() {
  const { assinatura, mensagemRenovacao, definirMensagemRenovacao } = useAuth();
  const [aberta, setAberta] = useState(false);
  if (mensagemRenovacao && assinatura?.estado !== 'carencia') {
    return (
      <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm">
        <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <p className="min-w-0 flex-1">{mensagemRenovacao}</p>
        <Button type="button" variant="ghost" size="icon" className="size-6" aria-label="Fechar aviso" onClick={() => definirMensagemRenovacao(null)}>
          <X />
        </Button>
      </div>
    );
  }
  if (assinatura?.estado !== 'carencia' || assinatura.dias_restantes === null) return null;
  return (
    <div role="status" className="mb-6 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1">
          <strong>Sua assinatura venceu em {formatarDia(assinatura.vencimento)}.</strong> {textoCarencia(assinatura.dias_restantes)} Renove agora: cole a licença nova ou fale com a gente.
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setAberta((v) => !v)} aria-expanded={aberta}>
            Colar licença
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={SUPORTE.link} target="_blank" rel="noreferrer">
              <MessageCircle /> WhatsApp
            </a>
          </Button>
        </div>
      </div>
      {aberta && <CampoLicenca className="mt-3" />}
    </div>
  );
}
