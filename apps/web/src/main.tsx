import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Wordmark } from './components/Wordmark';
import { supabaseNaoConfigurado } from './lib/supabase';
import './index.css';

function FaltaConfiguracao() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Wordmark className="text-2xl" />
      <p className="max-w-md text-sm text-muted-foreground">
        O painel não encontrou as variáveis <code className="font-mono">VITE_SUPABASE_URL</code> e{' '}
        <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> (ou{' '}
        <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>). Defina-as no Netlify (ou em{' '}
        <code className="font-mono">apps/web/.env.local</code>) e gere o build de novo.
      </p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{supabaseNaoConfigurado ? <FaltaConfiguracao /> : <App />}</StrictMode>,
);
