import { Fragment, type ReactNode } from 'react';

/** Mensagem do Telegram (HTML limitado: b, i, s, code, a) como elementos React. Nunca usa innerHTML. */
export function HtmlTelegram({ html }: { html: string }) {
  const partes = html.split(/(<\/?(?:b|i|s|code|a)(?:\s[^>]*)?>)/g);
  const pilha: { tag: string; filhos: ReactNode[] }[] = [{ tag: 'raiz', filhos: [] }];
  const decodificar = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  let k = 0;
  for (const p of partes) {
    const abre = /^<(b|i|s|code|a)(?:\s[^>]*)?>$/.exec(p);
    const fecha = /^<\/(b|i|s|code|a)>$/.exec(p);
    if (abre) pilha.push({ tag: abre[1]!, filhos: [] });
    else if (fecha && pilha.length > 1) {
      const topo = pilha.pop()!;
      const chave = k++;
      const filhos = <Fragment key={chave}>{topo.filhos}</Fragment>;
      const el =
        topo.tag === 'b' ? <strong key={chave}>{filhos}</strong>
        : topo.tag === 'i' ? <em key={chave}>{filhos}</em>
        : topo.tag === 's' ? <s key={chave}>{filhos}</s>
        : topo.tag === 'code' ? <code key={chave} className="rounded bg-muted px-1 font-mono text-[0.9em]">{filhos}</code>
        : <span key={chave} className="text-primary underline">{filhos}</span>;
      pilha[pilha.length - 1]!.filhos.push(el);
    } else if (p) pilha[pilha.length - 1]!.filhos.push(decodificar(p));
  }
  while (pilha.length > 1) {
    const topo = pilha.pop()!;
    pilha[pilha.length - 1]!.filhos.push(...topo.filhos);
  }
  return <>{pilha[0]!.filhos}</>;
}

/** Mensagem do WhatsApp (*negrito*, _itálico_, ~riscado~, `código`) como elementos React. */
export function TextoWhatsapp({ texto }: { texto: string }) {
  const partes = texto.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g);
  return (
    <>
      {partes.map((p, i) => {
        const m = /^([*_~`])(.+)\1$/.exec(p);
        if (!m) return <Fragment key={i}>{p}</Fragment>;
        if (m[1] === '*') return <strong key={i}>{m[2]}</strong>;
        if (m[1] === '_') return <em key={i}>{m[2]}</em>;
        if (m[1] === '~') return <s key={i}>{m[2]}</s>;
        return <code key={i} className="rounded bg-muted px-1 font-mono text-[0.9em]">{m[2]}</code>;
      })}
    </>
  );
}
