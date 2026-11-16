import { temRecurso } from '@intelligentflow/core';
import { ChevronRight, LifeBuoy, Lock, LogOut, MessageCircle, Puzzle, ShieldCheck } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { nomeDoUsuario, useAuth } from '@/auth/AuthProvider';
import { Wordmark } from '@/components/Wordmark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEhAdmin } from '@/lib/admin';
import { useCriticosAbertos } from '@/lib/avisos';
import { MENU } from '@/lib/menu';
import { RodapeLegal } from '@/components/RodapeLegal';
import { SUPORTE } from '@/lib/suporte';
import { cn } from '@/lib/utils';

export function Sidebar({ aoNavegar }: { aoNavegar?: () => void }) {
  const auth = useAuth();
  const features = auth.conta?.plano?.features;
  const criticos = useCriticosAbertos(auth.conta?.id);
  const ehAdmin = useEhAdmin(auth.session?.user.id);
  const secoes = [...new Set(MENU.map((i) => i.secao))];

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 shrink-0 items-center border-b px-5">
        <Link to="/" onClick={aoNavegar} className="text-foreground">
          <Wordmark />
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Menu principal">
        {secoes.map((secao) => (
          <div key={secao} className="mb-3">
            <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{secao}</p>
            <ul className="space-y-0.5">
              {MENU.filter((i) => i.secao === secao).map((item) => {
                const bloqueado = item.recurso ? !temRecurso(features, item.recurso) : false;
                const Icone = item.icone;
                return (
                  <li key={item.rota}>
                    <NavLink
                      to={item.rota}
                      end={item.rota === '/'}
                      onClick={aoNavegar}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-secondary hover:text-foreground',
                          isActive && 'bg-sidebar-active font-medium text-sidebar-active-foreground hover:bg-sidebar-active',
                        )
                      }
                    >
                      <Icone className="size-4 shrink-0" />
                      <span className="flex-1 truncate">{item.rotulo}</span>
                      {item.rota === '/avisos' && criticos > 0 && (
                        <Badge variant="destructive" aria-label={`${criticos} avisos críticos`}>
                          {criticos}
                        </Badge>
                      )}
                      {bloqueado && <Lock className="size-3.5 shrink-0 opacity-70" aria-label="Plano superior" />}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {ehAdmin && (
          <div className="mb-3">
            <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Plataforma</p>
            <NavLink
              to="/admin"
              onClick={aoNavegar}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-secondary hover:text-foreground',
                  isActive && 'bg-sidebar-active font-medium text-sidebar-active-foreground hover:bg-sidebar-active',
                )
              }
            >
              <ShieldCheck className="size-4 shrink-0" />
              <span className="flex-1 truncate">Administração</span>
            </NavLink>
          </div>
        )}
      </nav>

      <div className="shrink-0 space-y-2 border-t p-3">
        <Link
          to="/extensao"
          onClick={aoNavegar}
          className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm hover:bg-secondary"
        >
          <Puzzle className="size-4 text-brand-cyan" />
          <span className="flex-1">Extensão do Chrome</span>
          <ChevronRight className="size-4 opacity-60" />
        </Link>
        <Link
          to="/ajuda"
          onClick={aoNavegar}
          className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm hover:bg-secondary"
        >
          <LifeBuoy className="size-4 text-brand-cyan" />
          <span className="flex-1">Dicas e tutoriais</span>
          <ChevronRight className="size-4 opacity-60" />
        </Link>
        <a
          href={SUPORTE.link}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm hover:bg-secondary"
        >
          <MessageCircle className="size-4 text-success" />
          <span className="min-w-0 flex-1">
            <span className="block">Suporte via WhatsApp</span>
            <span className="block text-[11px] text-muted-foreground">{SUPORTE.numeroFormatado}</span>
          </span>
          <ChevronRight className="size-4 opacity-60" />
        </a>
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <Badge variant="brand">{auth.conta?.plano?.name ?? '—'}</Badge>
          <Link to="/planos" onClick={aoNavegar} className="text-xs font-medium text-primary hover:underline">
            Escolher plano →
          </Link>
        </div>
        <div className="flex items-center gap-2 px-1">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{nomeDoUsuario(auth)}</p>
            <p className="truncate text-xs text-muted-foreground">{auth.session?.user.email}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void auth.sair()} aria-label="Sair" title="Sair">
            <LogOut />
          </Button>
        </div>
        <RodapeLegal className="px-1 text-[11px]" aoNavegar={aoNavegar} />
      </div>
    </div>
  );
}
