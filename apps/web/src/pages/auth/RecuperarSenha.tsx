import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, traduzErroAuth } from '@/lib/supabase';
import { AuthShell, Aviso } from './AuthShell';

export function RecuperarSenha() {
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    setEnviando(false);
    if (error) return setErro(traduzErroAuth(error.message));
    setEnviado(true);
  }

  return (
    <AuthShell titulo="Recuperar senha" descricao="Enviamos um link para você criar uma senha nova.">
      {enviado ? (
        <div className="space-y-4">
          <Aviso tipo="ok">Se existir uma conta com este email, o link chega em instantes.</Aviso>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">Voltar para o login</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <Button type="submit" variant="brand" className="w-full" disabled={enviando}>
            {enviando && <Loader2 className="animate-spin" />}
            Enviar link
          </Button>
          <p className="text-center text-sm">
            <Link to="/login" className="text-primary hover:underline">
              Voltar para o login
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
