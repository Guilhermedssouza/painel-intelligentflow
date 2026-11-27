import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { CampoCodigo } from '@/components/CampoCodigo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useEhAdmin } from '@/lib/admin';
import { formatarData } from '@/lib/datas';
import { confirmarCodigo, iniciarCadastro, removerFator, useMfa } from '@/lib/mfa';
import { Aviso } from '@/pages/auth/AuthShell';

interface Cadastro {
  fatorId: string;
  qrSvg: string;
  segredo: string;
}

/**
 * Cadastro do autenticador (app de códigos, TOTP). Só aparece para administrador da plataforma.
 * O código é pedido aqui e no /admin, nunca no login.
 */
export function CartaoAutenticador() {
  const { session } = useAuth();
  const ehAdmin = useEhAdmin(session?.user.id);
  const mfa = useMfa(ehAdmin);
  const { state } = useLocation();
  const [cadastro, setCadastro] = useState<Cadastro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState(false);
  const cartao = useRef<HTMLDivElement>(null);
  const veioDoAdmin = (state as { deAdmin?: boolean } | null)?.deAdmin === true;

  useEffect(() => {
    if (veioDoAdmin && ehAdmin) cartao.current?.scrollIntoView({ block: 'center' });
  }, [veioDoAdmin, ehAdmin, mfa.carregando]);

  if (!ehAdmin) return null;

  async function comecar() {
    setErro(null);
    setAviso(null);
    const r = await iniciarCadastro();
    if (r.ok) setCadastro({ fatorId: r.fatorId, qrSvg: r.qrSvg, segredo: r.segredo });
    else setErro(r.erro);
  }

  return (
    <div ref={cartao} id="autenticador" className="lg:col-span-2">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5" /> Autenticador da Administração
            </CardTitle>
            {!mfa.carregando && <Badge variant={mfa.fatores.length ? 'brand' : 'outline'}>{mfa.fatores.length ? 'Ativo' : 'Não cadastrado'}</Badge>}
          </div>
          <CardDescription>
            Um aplicativo de códigos (Google Authenticator, Authy, 1Password…) gera um código de 6 números. Ele é pedido só na Administração, nunca no login.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {veioDoAdmin && !mfa.fatores.length && !cadastro && (
            <Aviso tipo="erro">A Administração exige o autenticador. Cadastre o seu abaixo e volte ao /admin.</Aviso>
          )}
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          {aviso && <Aviso tipo="ok">{aviso}</Aviso>}

          {mfa.carregando && <p className="text-sm text-muted-foreground">Carregando…</p>}

          {!mfa.carregando && !mfa.fatores.length && !cadastro && (
            <Button variant="brand" onClick={comecar}>
              Cadastrar autenticador
            </Button>
          )}

          {cadastro && (
            <div className="space-y-4">
              <p className="text-sm">1. No aplicativo, escolha adicionar conta e leia o QR Code (ou digite a chave abaixo).</p>
              <div className="flex flex-wrap items-center gap-4">
                <img src={cadastro.qrSvg} alt="QR Code do autenticador" className="size-44 rounded-md bg-white p-2" />
                <div className="min-w-0 text-sm">
                  <p className="text-muted-foreground">Chave para digitar à mão</p>
                  <p className="font-mono text-xs break-all select-all">{cadastro.segredo}</p>
                </div>
              </div>
              <p className="text-sm">2. Digite o código que o aplicativo mostrou para confirmar.</p>
              <CampoCodigo
                id="codigo-cadastro"
                rotuloBotao="Confirmar e ativar"
                aoEnviar={async (codigo) => {
                  const r = await confirmarCodigo(cadastro.fatorId, codigo);
                  if (r.ok) {
                    setCadastro(null);
                    setAviso('Autenticador ativo. Esta sessão já está confirmada.');
                    await mfa.recarregar();
                  }
                  return r;
                }}
              />
            </div>
          )}

          {!mfa.carregando && mfa.fatores.length > 0 && (
            <div className="space-y-3">
              {mfa.fatores.map((f) => (
                <p key={f.id} className="text-sm">
                  Cadastrado em {formatarData(f.criadoEm)}. Esta sessão: <strong>{mfa.nivel === 'aal2' ? 'confirmada com código' : 'só com senha'}</strong>.
                </p>
              ))}
              {!removendo ? (
                <Button variant="outline" onClick={() => setRemovendo(true)}>
                  Remover autenticador
                </Button>
              ) : (
                <div className="space-y-3 rounded-lg border border-destructive/40 p-3">
                  <p className="text-sm">Digite o código atual para remover. Com a trava do /admin ligada, sem autenticador você perde o acesso à Administração até cadastrar outro aqui.</p>
                  <CampoCodigo
                    id="codigo-remover"
                    variante="destructive"
                    rotuloBotao="Remover autenticador"
                    aoEnviar={async (codigo) => {
                      const r = await removerFator(mfa.fatores[0]!.id, codigo);
                      if (r.ok) {
                        setRemovendo(false);
                        setAviso('Autenticador removido.');
                        await mfa.recarregar();
                      }
                      return r;
                    }}
                  />
                  <Button variant="ghost" size="sm" onClick={() => setRemovendo(false)}>
                    Cancelar
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
