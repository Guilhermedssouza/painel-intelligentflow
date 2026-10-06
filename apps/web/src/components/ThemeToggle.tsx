import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

type Tema = 'dark' | 'light';

function temaAtual(): Tema {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function ThemeToggle() {
  const [tema, setTema] = useState<Tema>(temaAtual);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', tema === 'dark');
    try {
      localStorage.setItem('if-tema', tema);
    } catch {
      /* navegador sem storage: tema vale só nesta aba */
    }
  }, [tema]);

  const proximo = tema === 'dark' ? 'light' : 'dark';
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setTema(proximo)}
      aria-label={proximo === 'light' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
      title={proximo === 'light' ? 'Tema claro' : 'Tema escuro'}
    >
      {tema === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}
