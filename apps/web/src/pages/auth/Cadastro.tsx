import { extrairLicenca, validarCadastroComLicenca } from '@intelligentflow/core';
import { Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { chamarWorkerPublico } from '@/lib/worker';
import { AuthShell, Aviso } from './AuthShell';

/**
 * Cadastro por licença (item 4a). O cadastro público do Supabase continua DESLIGADO: quem cria a conta é o worker, que
 * confere a licença, registra o aceite dos termos e aplica o plano. Depois entra com o e-mail e a senha que acabou de criar.
 */
export function Cadastro() {
  const navegar = useNavigate();
  const { definirMensagemRenovacao } = useAuth();
  const [licenca, setLicenca] = useState('');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function cadastrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (senha !== confirmar) return setErro('As senhas não conferem.');
    // Mesmas regras do servidor (core): sem aceite, e-mail ou senha ruins, nada é enviado.
    const v = validarCadastroComLicenca({ licenca, nome, email, senha, aceitouTermos });
    if (!v.ok) return setErro(v.erro);
    setEnviando(true);
    const r = await chamarWorkerPublico<{ aviso_bonus?: string }>('/licencas/cadastro', { licenca, nome, email, senha, aceitouTermos });
    if (!r.ok) {
      setEnviando(false);
      return setErro(r.erro);
    }
    // Chave com bônus: o cliente lê, com a data, que o plano maior é temporário (a mesma frase vai para a barra do painel).
    const avisoBonus = r.aviso_bonus ?? null;
    const { error } = await supabase.auth.signInWithPassword({ email: v.valor.email, password: senha });
    setEnviando(false);
    if (error) return navegar('/login', { replace: true, state: { aviso: `Conta criada. ${avisoBonus ?? ''} Entre com seu e-mail e senha.`.replace('  ', ' ') } });
    if (avisoBonus) definirMensagemRenovacao(avisoBonus);
    navegar('/', { replace: true });
  }

  return (
    <AuthShell titulo="Criar conta com a licença" descricao="Cole a licença que você recebeu para ativar o seu acesso.">
      <form onSubmit={cadastrar} className="space-y-4" autoComplete="off">
        <div className="space-y-2">
          <Label htmlFor="licenca">Licença</Label>
          <Input
            id="licenca"
            className="font-mono uppercase"
            placeholder="IF-XXXXX-XXXXX-XXXXX-XXXXX"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={600}
            value={licenca}
            onChange={(e) => setLicenca(extrairLicenca(e.target.value) ?? e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Pode colar a mensagem inteira que você recebeu: o painel pega só o código.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="nome">Seu nome</Label>
          <Input id="nome" autoComplete="name" required value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="senha">Senha (mínimo 10 caracteres)</Label>
          <Input id="senha" type="password" autoComplete="new-password" required minLength={10} maxLength={72} value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmar">Confirmar senha</Label>
          <Input id="confirmar" type="password" autoComplete="new-password" required value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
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
