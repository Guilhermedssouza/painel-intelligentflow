import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { AuthProvider } from '@/auth/AuthProvider';
import { RequireAuth, SomenteDeslogado } from '@/auth/RequireAuth';
import { AppLayout } from '@/layout/AppLayout';
import { Ajuda, ArtigoAjuda } from '@/pages/Ajuda';
import { Admin } from '@/pages/Admin';
import { Automacoes } from '@/pages/Automacoes';
import { Campanhas } from '@/pages/Campanhas';
import { Canais } from '@/pages/Canais';
import { Configuracoes } from '@/pages/Configuracoes';
import { ConviteAutomatico } from '@/pages/ConviteAutomatico';
import { Dashboard } from '@/pages/Dashboard';
import { Disparar } from '@/pages/Disparar';
import { Extensao } from '@/pages/Extensao';
import { Grupos } from '@/pages/Grupos';
import { Historico } from '@/pages/Historico';
import { PaginaLegal } from '@/pages/Legal';
import { LinksInteligentes } from '@/pages/LinksInteligentes';
import { Marketplaces } from '@/pages/Marketplaces';
import { Monitoramento } from '@/pages/Monitoramento';
import { NaoEncontrada } from '@/pages/NaoEncontrada';
import { PaginasPonte } from '@/pages/PaginasPonte';
import { Planos } from '@/pages/Planos';
import { Producao } from '@/pages/Producao';
import { Produtos } from '@/pages/Produtos';
import { Transmissao } from '@/pages/Transmissao';
import { Avisos } from '@/pages/Avisos';
import { Cadastro } from '@/pages/auth/Cadastro';
import { Login } from '@/pages/auth/Login';
import { RecuperarSenha } from '@/pages/auth/RecuperarSenha';
import { RedefinirSenha } from '@/pages/auth/RedefinirSenha';

const router = createBrowserRouter([
  {
    element: <SomenteDeslogado />,
    children: [
      { path: '/login', element: <Login /> },
      { path: '/cadastro', element: <Cadastro /> },
      { path: '/recuperar-senha', element: <RecuperarSenha /> },
    ],
  },
  { path: '/redefinir-senha', element: <RedefinirSenha /> },
  { path: '/ajuda', element: <Ajuda /> },
  { path: '/ajuda/:slug', element: <ArtigoAjuda /> },
  { path: '/termos', element: <PaginaLegal slug="termos" /> },
  { path: '/privacidade', element: <PaginaLegal slug="privacidade" /> },
  { path: '/contato', element: <PaginaLegal slug="contato" /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <Dashboard /> },
          { path: '/marketplaces', element: <Marketplaces /> },
          { path: '/canais', element: <Canais /> },
          { path: '/grupos', element: <Grupos /> },
          { path: '/produtos', element: <Produtos /> },
          { path: '/producao', element: <Producao /> },
          { path: '/automacoes', element: <Automacoes /> },
          { path: '/convite-automatico', element: <ConviteAutomatico /> },
          { path: '/disparar', element: <Disparar /> },
          { path: '/transmissao', element: <Transmissao /> },
          // Telas tiradas do produto (item 5a): quem tinha o endereço salvo cai em Campanhas.
          { path: '/visao-business', element: <Navigate to="/campanhas" replace /> },
          { path: '/links-inteligentes', element: <LinksInteligentes /> },
          { path: '/paginas-ponte', element: <PaginasPonte /> },
          { path: '/meta-ads', element: <Navigate to="/campanhas" replace /> },
          { path: '/campanhas', element: <Campanhas /> },
          { path: '/monitoramento', element: <Monitoramento /> },
          { path: '/historico', element: <Historico /> },
          { path: '/avisos', element: <Avisos /> },
          { path: '/configuracoes', element: <Configuracoes /> },
          { path: '/extensao', element: <Extensao /> },
          { path: '/planos', element: <Planos /> },
          { path: '/admin', element: <Admin /> },
          { path: '*', element: <NaoEncontrada /> },
        ],
      },
    ],
  },
]);

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}
