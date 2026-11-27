import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { CartaoAutenticador } from '@/components/CartaoAutenticador';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { contar } from '@/lib/consultas';
import { formatarData, formatarDataHora } from '@/lib/datas';
import { supabase, traduzErroAuth } from '@/lib/supabase';
import { useConsulta } from '@/lib/useConsulta';
import { Aviso } from './auth/AuthShell';

function Uso({ rotulo, usado, limite }: { rotulo: string; usado: number | undefined; limite: number | null | undefined }) {
  return (
    <div className="rounded-lg bg-muted p-3">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="text-lg font-bold">
        {usado ?? '—'} / {limite ?? '∞'}
      </p>
    </div>
  );
}

function Perfil() {
  const { session, nomeExibicao, recarregarConta } = useAuth();
  const [nome, setNome] = useState(nomeExibicao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  useEffect(() => setNome(nomeExibicao ?? ''), [nomeExibicao]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setSalvando(true);
    setMsg(null);
    const { error } = await supabase
      .from('profiles')
      .upsert({ user_id: session.user.id, display_name: nome.trim() || null });
    setSalvando(false);
    if (error) return setMsg({ tipo: 'erro', texto: error.message });
    setMsg({ tipo: 'ok', texto: 'Perfil salvo.' });
    void recarregarConta();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Perfil</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={salvar} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="nome-exibicao">Nome de exibição</Label>
            <Input id="nome-exibicao" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email-perfil">Email</Label>
            <Input id="email-perfil" value={session?.user.email ?? ''} disabled />
          </div>
          {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
          <Button type="submit" disabled={salvando}>
            {salvando && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Seguranca() {
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  async function alterar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (senha.length < 8) return setMsg({ tipo: 'erro', texto: 'A senha precisa ter pelo menos 8 caracteres.' });
    if (senha !== confirmar) return setMsg({ tipo: 'erro', texto: 'As senhas não conferem.' });
    setSalvando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setSalvando(false);
    if (error) return setMsg({ tipo: 'erro', texto: traduzErroAuth(error.message) });
    setSenha('');
    setConfirmar('');
    setMsg({ tipo: 'ok', texto: 'Senha alterada.' });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Segurança</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={alterar} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="nova-senha">Nova senha</Label>
            <Input
              id="nova-senha"
              type="password"
              autoComplete="new-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmar-senha">Confirmar nova senha</Label>
            <Input
              id="confirmar-senha"
              type="password"
              autoComplete="new-password"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
            />
          </div>
          {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
          <Button type="submit" disabled={salvando}>
            {salvando && <Loader2 className="animate-spin" />}
            Alterar senha
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function Configuracoes() {
  const { conta, session } = useAuth();
  const { dados: uso } = useConsulta(
    async () => ({
      marketplaces: await contar('marketplace_status', (q) => q.eq('status', 'conectado')),
      grupos: await contar('dispatch_groups'),
    }),
    [conta?.id],
  );

  return (
    <>
      <PageHeader ajuda="configuracoes" titulo="Configurações" subtitulo="Assinatura, perfil e segurança da sua conta." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Assinatura</CardTitle>
              <Badge variant="brand">{conta?.plano?.name ?? '—'}</Badge>
            </div>
            <CardDescription>Uso do plano atual.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Uso rotulo="Marketplaces" usado={uso?.marketplaces} limite={conta?.plano?.max_marketplaces} />
              <Uso rotulo="Grupos de disparo" usado={uso?.grupos} limite={conta?.plano?.max_groups} />
            </div>
            <Button asChild variant="brand">
              <Link to="/planos">Ver planos</Link>
            </Button>
          </CardContent>
        </Card>

        <Perfil />
        <Seguranca />
        <CartaoAutenticador />

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Informações da conta</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">ID</dt>
                <dd className="font-mono text-xs break-all">{conta?.id ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Data de cadastro</dt>
                <dd>{formatarData(conta?.created_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Último login</dt>
                <dd>{formatarDataHora(session?.user.last_sign_in_at)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
