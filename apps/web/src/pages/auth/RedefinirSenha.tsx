import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { Carregando } from '@/components/Carregando';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, traduzErroAuth } from '@/lib/supabase';
import { AuthShell, Aviso } from './AuthShell';

/** Destino do link de "Recuperar senha". O Supabase cria a sessão a partir do link e dispara PASSWORD_RECOVERY. */
export function RedefinirSenha() {
  const { session, carregando, concluirRecuperacao } = useAuth();
  const navegar = useNavigate();
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (carregando && !session) return <Carregando />;

  if (!session) {
    return (
      <AuthShell titulo="Link inválido ou expirado" descricao="Peça um novo link de recuperação.">
        <Button asChild variant="brand" className="w-full">
          <Link to="/recuperar-senha">Pedir novo link</Link>
        </Button>
      </AuthShell>
    );
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (senha.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.');
    if (senha !== confirmar) return setErro('As senhas não conferem.');
    setEnviando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setEnviando(false);
    if (error) return setErro(traduzErroAuth(error.message));
    concluirRecuperacao();
    navegar('/', { replace: true });
  }

  return (
    <AuthShell titulo="Criar nova senha" descricao={session.user.email}>
      <form onSubmit={salvar} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="senha">Nova senha</Label>
          <Input
            id="senha"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmar">Confirmar nova senha</Label>
          <Input
            id="confirmar"
            type="password"
            autoComplete="new-password"
            required
            value={confirmar}
            onChange={(e) => setConfirmar(e.target.value)}
          />
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Button type="submit" variant="brand" className="w-full" disabled={enviando}>
          {enviando && <Loader2 className="animate-spin" />}
          Salvar nova senha
        </Button>
      </form>
    </AuthShell>
  );
}
