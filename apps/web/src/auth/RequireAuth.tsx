import { Navigate, Outlet, useLocation } from 'react-router';
import { Carregando } from '@/components/Carregando';
import { useAuth } from './AuthProvider';

export function RequireAuth() {
  const { session, carregando, recuperandoSenha } = useAuth();
  const local = useLocation();
  if (carregando && !session) return <Carregando />;
  if (!session) return <Navigate to="/login" replace state={{ de: local.pathname }} />;
  if (recuperandoSenha) return <Navigate to="/redefinir-senha" replace />;
  return <Outlet />;
}

/** Telas de login/cadastro: quem já está logado vai direto para o painel. */
export function SomenteDeslogado() {
  const { session, carregando, recuperandoSenha } = useAuth();
  if (carregando && !session) return <Carregando />;
  if (session && !recuperandoSenha) return <Navigate to="/" replace />;
  return <Outlet />;
}
