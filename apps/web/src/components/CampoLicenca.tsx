import { extrairLicenca, formatarDia } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth, type Assinatura } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { chamarWorker } from '@/lib/worker';

/**
 * Colar uma licença para renovar. O worker confere (uso único, limite de tentativas); aqui só se envia e se mostra a resposta.
 * A licença fica só no estado deste campo: nunca vai para localStorage, URL nem log.
 */
export function CampoLicenca({ rotulo = 'Licença', className }: { rotulo?: string; className?: string }) {
  const { recarregarAssinatura, definirMensagemRenovacao } = useAuth();
  const [licenca, setLicenca] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function resgatar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setOk(null);
    setOcupado(true);
    const r = await chamarWorker<{ assinatura: Assinatura; aviso_bonus?: string }>('/assinatura/resgatar', { licenca });
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    setLicenca('');
    // Com bônus, o plano atual é o promocional: a confirmação diz qual é o pago, até quando vai o bônus e que depois a conta volta.
    const msg = r.aviso_bonus
      ? `Licença aplicada. ${r.aviso_bonus} O plano pago vai até ${formatarDia(r.assinatura.vencimento)}.`
      : `Licença aplicada. Seu plano ${r.assinatura.plano ?? ''} vai até ${formatarDia(r.assinatura.vencimento)}.`;
    setOk(msg);
    definirMensagemRenovacao(msg); // a faixa/tela some quando o estado muda: a confirmação continua na barra do painel
    await recarregarAssinatura();
  }

  return (
    <form onSubmit={resgatar} className={className} autoComplete="off">
      <Label htmlFor="campo-licenca">{rotulo}</Label>
      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
        <Input
          id="campo-licenca"
          className="font-mono uppercase"
          placeholder="IF-XXXXX-XXXXX-XXXXX-XXXXX"
          value={licenca}
          maxLength={600}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(e) => setLicenca(extrairLicenca(e.target.value) ?? e.target.value)}
        />
        <Button type="submit" variant="brand" disabled={ocupado || licenca.trim().length < 10}>
          {ocupado && <Loader2 className="animate-spin" />} Usar licença
        </Button>
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {erro}
        </p>
      )}
      {ok && (
        <p role="status" className="mt-2 text-sm text-success">
          {ok}
        </p>
      )}
    </form>
  );
}
