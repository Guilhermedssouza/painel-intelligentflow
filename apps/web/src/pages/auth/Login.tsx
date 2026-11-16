import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, traduzErroAuth } from '@/lib/supabase';
import { AuthShell, Aviso } from './AuthShell';

export function Login() {
  const navegar = useNavigate();
  const local = useLocation();
  const destino = (local.state as { de?: string } | null)?.de ?? '/';
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState<'senha' | 'link' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>((local.state as { aviso?: string } | null)?.aviso ?? null);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setOk(null);
    setEnviando('senha');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEnviando(null);
    if (error) return setErro(traduzErroAuth(error.message));
    navegar(destino, { replace: true });
  }

  async function linkMagico() {
    setErro(null);
    setOk(null);
    if (!email.trim()) return setErro('Digite seu email para receber o link.');
    setEnviando('link');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    });
    setEnviando(null);
    if (error) return setErro(traduzErroAuth(error.message));
    setOk('Se existir uma conta com este email, enviamos um link de acesso.');
  }

  return (
    <AuthShell titulo="Entrar" descricao="Acesse o painel de ofertas.">
      <form onSubmit={entrar} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="senha">Senha</Label>
            <Link to="/recuperar-senha" className="text-xs text-primary hover:underline">
              Esqueci minha senha
            </Link>
          </div>
          <Input
            id="senha"
            type="password"
            autoComplete="current-password"
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        <Button type="submit" variant="brand" className="w-full" disabled={!!enviando}>
          {enviando === 'senha' && <Loader2 className="animate-spin" />}
          Entrar
        </Button>
        <Button type="button" variant="outline" className="w-full" disabled={!!enviando} onClick={() => void linkMagico()}>
          {enviando === 'link' && <Loader2 className="animate-spin" />}
          Receber link de acesso por email
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Comprou o acesso?{' '}
          <Link to="/cadastro" className="font-medium text-primary hover:underline">
            Criar conta com a licença
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
