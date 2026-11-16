import { validarCadastro } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, traduzErroAuth } from '@/lib/supabase';
import { AuthShell, Aviso } from './AuthShell';

export function Cadastro() {
  const navegar = useNavigate();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarEmail, setConfirmarEmail] = useState(false);

  async function cadastrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    // Regras no core (testadas): sem o aceite dos termos nada é enviado ao Supabase.
    const v = validarCadastro({ nome, email, senha, confirmar, aceitouTermos });
    if (!v.ok) return setErro(v.erro);
    setEnviando(true);
    // O trigger on_auth_user_created cria a conta, o vínculo de dono e a instância if-xxxxxxxx, e grava o aceite
    // (versão dos termos nos metadados; a data é a hora do servidor).
    const { data, error } = await supabase.auth.signUp({
      email: v.valor.email,
      password: v.valor.senha,
      options: { data: v.valor.metadados, emailRedirectTo: window.location.origin },
    });
    setEnviando(false);
    if (error) return setErro(traduzErroAuth(error.message));
    if (data.session) return navegar('/', { replace: true });
    setConfirmarEmail(true);
  }

  if (confirmarEmail) {
    return (
      <AuthShell titulo="Confira seu email" descricao={`Enviamos um link de confirmação para ${email.trim()}.`}>
        <p className="text-sm text-muted-foreground">
          Abra o link para ativar a conta. Se não aparecer em alguns minutos, olhe a caixa de spam.
        </p>
        <Button asChild variant="outline" className="mt-4 w-full">
          <Link to="/login">Voltar para o login</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell titulo="Criar conta" descricao="Comece a disparar ofertas nos seus grupos.">
      <form onSubmit={cadastrar} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="nome">Seu nome</Label>
          <Input id="nome" autoComplete="name" required value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="senha">Senha</Label>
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
          <Label htmlFor="confirmar">Confirmar senha</Label>
          <Input
            id="confirmar"
            type="password"
            autoComplete="new-password"
            required
            value={confirmar}
            onChange={(e) => setConfirmar(e.target.value)}
          />
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id="aceite" className="mt-0.5" checked={aceitouTermos} onChange={(e) => setAceitouTermos(e.target.checked)} />
          <Label htmlFor="aceite" className="block text-sm leading-snug font-normal">
            Li e aceito os{' '}
            <Link to="/termos" target="_blank" className="font-medium text-primary hover:underline">Termos de uso</Link>{' '}
            e a{' '}
            <Link to="/privacidade" target="_blank" className="font-medium text-primary hover:underline">Política de Privacidade</Link>.
          </Label>
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Button type="submit" variant="brand" className="w-full" disabled={enviando}>
          {enviando && <Loader2 className="animate-spin" />}
          Criar conta
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Já tem conta?{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Entrar
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
