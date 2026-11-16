import { Navigate, Outlet, useLocation } from 'react-router';
import { AssinaturaVencida } from '@/components/AssinaturaVencida';
import { Carregando } from '@/components/Carregando';
import { ContaSuspensa } from '@/components/ContaSuspensa';
import { useAuth } from './AuthProvider';

export function RequireAuth() {
  const { session, carregando, recuperandoSenha, contaSuspensa, assinatura } = useAuth();
  const local = useLocation();
  if (carregando && !session) return <Carregando />;
  if (!session) return <Navigate to="/login" replace state={{ de: local.pathname }} />;
  if (recuperandoSenha) return <Navigate to="/redefinir-senha" replace />;
  // Conta suspensa: nenhuma tela do painel abre (o banco e o worker já recusam tudo; aqui é só a explicação).
  if (contaSuspensa) return <ContaSuspensa />;
  // Assinatura vencida há mais de 7 dias: o worker recusa tudo; aqui fica só a tela para colar uma licença nova.
  if (assinatura?.estado === 'bloqueada') return <AssinaturaVencida />;
  return <Outlet />;
}

/** Telas de login/cadastro: quem já está logado vai direto para o painel. */
export function SomenteDeslogado() {
  const { session, carregando, recuperandoSenha } = useAuth();
  if (carregando && !session) return <Carregando />;
  if (session && !recuperandoSenha) return <Navigate to="/" replace />;
  return <Outlet />;
}
