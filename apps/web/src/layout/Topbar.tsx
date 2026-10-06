import { LogOut, Menu, User } from 'lucide-react';
import { Link } from 'react-router';
import { nomeDoUsuario, useAuth } from '@/auth/AuthProvider';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Wordmark } from '@/components/Wordmark';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? (partes.at(-1)?.[0] ?? '') : '')).toUpperCase() || '?';
}

export function Topbar({ abrirMenu }: { abrirMenu: () => void }) {
  const auth = useAuth();
  const nome = nomeDoUsuario(auth);
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={abrirMenu} aria-label="Abrir menu">
        <Menu />
      </Button>
      <Link to="/" className="lg:hidden">
        <Wordmark className="text-base" />
      </Link>
      <div className="flex-1" />
      <ThemeToggle />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="gap-2 px-2" aria-label="Menu do usuário">
            <span className="flex size-7 items-center justify-center rounded-full bg-brand-gradient text-xs font-bold text-white">
              {iniciais(nome)}
            </span>
            <span className="hidden max-w-40 truncate text-sm sm:inline">{nome}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
            {auth.session?.user.email}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/configuracoes">
              <User /> Perfil
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void auth.sair()}>
            <LogOut /> Sair
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
