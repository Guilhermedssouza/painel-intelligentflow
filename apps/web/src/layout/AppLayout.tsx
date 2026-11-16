import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { FaixaAssinatura } from '@/components/FaixaAssinatura';
import { FaixaBonus } from '@/components/FaixaBonus';
import { Button } from '@/components/ui/button';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export function AppLayout() {
  const [menuAberto, setMenuAberto] = useState(false);
  const { erroConta } = useAuth();
  const local = useLocation();

  useEffect(() => setMenuAberto(false), [local.pathname]);

  useEffect(() => {
    if (!menuAberto) return;
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAberto(false);
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [menuAberto]);

  return (
    <div className="min-h-dvh">
      {/* Desktop: barra fixa */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r lg:block">
        <Sidebar />
      </aside>

      {/* Celular: gaveta */}
      {menuAberto && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuAberto(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r shadow-xl">
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-2.5 right-2 z-10"
              onClick={() => setMenuAberto(false)}
              aria-label="Fechar menu"
            >
              <X />
            </Button>
            <Sidebar aoNavegar={() => setMenuAberto(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-dvh flex-col lg:pl-64">
        <Topbar abrirMenu={() => setMenuAberto(true)} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <FaixaAssinatura />
          <FaixaBonus />
          {erroConta && (
            <div className="mb-6 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              Não foi possível carregar sua conta: {erroConta}
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
