import type { Bloco, Inline } from '@intelligentflow/core';
import { Info } from 'lucide-react';
import { Link } from 'react-router';

// Renderiza a árvore do leitor de Markdown. Só cria elementos React: o texto do artigo nunca vira HTML.
function Trecho({ itens }: { itens: Inline[] }) {
  return (
    <>
      {itens.map((i, n) => {
        if (i.tipo === 'negrito') return <strong key={n}>{i.texto}</strong>;
        if (i.tipo === 'codigo') return <code key={n} className="rounded bg-secondary px-1 py-0.5 font-mono text-[0.85em]">{i.texto}</code>;
        if (i.tipo === 'link') {
          const classe = 'font-medium text-primary hover:underline';
          if (i.href.startsWith('/')) return <Link key={n} to={i.href} className={classe}>{i.texto}</Link>;
          return (
            <a key={n} href={i.href} className={classe} {...(i.href.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
              {i.texto}
            </a>
          );
        }
        return <span key={n}>{i.texto}</span>;
      })}
    </>
  );
}

export function TextoAjuda({ blocos }: { blocos: Bloco[] }) {
  return (
    <div className="space-y-4 text-[15px] leading-relaxed">
      {blocos.map((b, n) => {
        switch (b.tipo) {
          case 'h2':
            return <h2 key={n} className="pt-3 text-lg font-semibold tracking-tight">{b.texto}</h2>;
          case 'h3':
            return <h3 key={n} className="pt-1 font-semibold">{b.texto}</h3>;
          case 'p':
            return <p key={n}><Trecho itens={b.itens} /></p>;
          case 'aviso':
            return (
              <p key={n} role="note" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                <Info className="mt-0.5 size-4 shrink-0" />
                <span><Trecho itens={b.itens} /></span>
              </p>
            );
          case 'ul':
            return (
              <ul key={n} className="list-disc space-y-1.5 pl-6">
                {b.itens.map((it, k) => <li key={k}><Trecho itens={it} /></li>)}
              </ul>
            );
          case 'ol':
            return (
              <ol key={n} className="list-decimal space-y-1.5 pl-6">
                {b.itens.map((it, k) => <li key={k}><Trecho itens={it} /></li>)}
              </ol>
            );
        }
      })}
    </div>
  );
}
