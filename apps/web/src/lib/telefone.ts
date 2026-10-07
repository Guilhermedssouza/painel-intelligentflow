/** 5511987654321 → +55 11 98765-4321 (outros formatos: só o + na frente). */
export function formatarTelefone(n: string | null | undefined): string {
  if (!n) return '';
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : `+${n}`;
}
