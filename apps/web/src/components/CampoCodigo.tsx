import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CODIGO_RE, type Resultado } from '@/lib/mfa';
import { Aviso } from '@/pages/auth/AuthShell';

/** Campo do código de 6 dígitos do autenticador + botão. `aoEnviar` devolve o resultado; o erro aparece aqui. */
export function CampoCodigo({
  id,
  rotuloBotao,
  variante = 'brand',
  aoEnviar,
}: {
  id: string;
  rotuloBotao: string;
  variante?: 'brand' | 'destructive' | 'outline';
  aoEnviar: (codigo: string) => Promise<Resultado>;
}) {
  const [codigo, setCodigo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    const r = await aoEnviar(codigo.trim());
    setEnviando(false);
    if (r.ok) setCodigo('');
    else setErro(r.erro);
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor={id}>Código do autenticador (6 números)</Label>
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          className="font-mono tracking-widest"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
        />
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <Button type="submit" variant={variante} disabled={enviando || !CODIGO_RE.test(codigo)}>
        {enviando && <Loader2 className="animate-spin" />}
        {rotuloBotao}
      </Button>
    </form>
  );
}
