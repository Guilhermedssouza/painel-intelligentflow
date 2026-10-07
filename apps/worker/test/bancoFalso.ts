// Banco em memória que imita o pedaço do supabase-js (PostgREST) usado em src/db.ts.
// Igual ao worker de verdade, NÃO tem RLS: se alguma consulta esquecer o filtro de account_id,
// o teste de isolamento enxerga a linha da outra conta e falha.

import { randomUUID } from 'node:crypto';

type Linha = Record<string, unknown>;
type Filtro = { col: string; op: 'eq' | 'neq'; valor: unknown };
type Erro = { code?: string; message: string } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BancoFalso {
  tabelas: Record<string, Linha[]> = {};
  /** Chaves únicas por tabela (para o 23505 do Postgres). */
  unicas: Record<string, string[][]> = {
    destinations: [['account_id', 'channel', 'external_id']],
    channel_telegram: [['account_id']],
    channel_whatsapp: [['account_id']],
    marketplace_credentials: [['account_id', 'marketplace']],
  };
  /** Colunas uuid: valor fora do formato dá erro 22P02, como no Postgres. */
  colunasUuid = new Set(['id', 'account_id', 'user_id']);
  /** Registro de toda consulta, para conferir filtros. */
  consultas: { tabela: string; op: string; filtros: Filtro[] }[] = [];

  linhas(tabela: string): Linha[] {
    return (this.tabelas[tabela] ??= []);
  }

  from(tabela: string): Consulta {
    return new Consulta(this, tabela);
  }

  violaUnica(tabela: string, linha: Linha, ignorar?: Linha): boolean {
    return (this.unicas[tabela] ?? []).some((cols) =>
      this.linhas(tabela).some((o) => o !== ignorar && cols.every((c) => o[c] === linha[c])),
    );
  }
}

type Resultado = { data: unknown; error: Erro };

class Consulta implements PromiseLike<Resultado> {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private filtros: Filtro[] = [];
  private payload: Linha | Linha[] | null = null;
  private onConflict: string[] = [];
  private ordem: string | null = null;
  private limite: number | null = null;
  private modo: 'lista' | 'single' | 'maybeSingle' = 'lista';
  private retornar = false;

  constructor(
    private readonly banco: BancoFalso,
    private readonly tabela: string,
  ) {}

  select(_cols?: string) {
    if (this.op !== 'select') this.retornar = true;
    return this;
  }
  insert(p: Linha | Linha[]) {
    this.op = 'insert';
    this.payload = p;
    return this;
  }
  update(p: Linha) {
    this.op = 'update';
    this.payload = p;
    return this;
  }
  upsert(p: Linha, o?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = p;
    this.onConflict = (o?.onConflict ?? 'id').split(',').map((s) => s.trim());
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'eq', valor });
    return this;
  }
  neq(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'neq', valor });
    return this;
  }
  order(col: string) {
    this.ordem = col;
    return this;
  }
  limit(n: number) {
    this.limite = n;
    return this;
  }
  single() {
    this.modo = 'single';
    return this;
  }
  maybeSingle() {
    this.modo = 'maybeSingle';
    return this;
  }

  then<A = Resultado, B = never>(
    ok?: ((v: Resultado) => A | PromiseLike<A>) | null,
    falha?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.executar())
      .then(ok, falha);
  }

  private casa = (l: Linha) => this.filtros.every((f) => (f.op === 'eq' ? l[f.col] === f.valor : l[f.col] !== f.valor));

  private executar(): Resultado {
    this.banco.consultas.push({ tabela: this.tabela, op: this.op, filtros: [...this.filtros] });
    for (const f of this.filtros) {
      if (this.banco.colunasUuid.has(f.col) && typeof f.valor === 'string' && !UUID.test(f.valor)) {
        return { data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } };
      }
    }
    const tabela = this.banco.linhas(this.tabela);
    let afetadas: Linha[] = [];

    if (this.op === 'select') {
      afetadas = tabela.filter(this.casa);
      if (this.ordem) afetadas.sort((a, b) => String(a[this.ordem!]).localeCompare(String(b[this.ordem!])));
      if (this.limite !== null) afetadas = afetadas.slice(0, this.limite);
    } else if (this.op === 'insert') {
      for (const p of [this.payload].flat() as Linha[]) {
        const nova = { id: randomUUID(), ...p };
        if (this.banco.violaUnica(this.tabela, nova)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        tabela.push(nova);
        afetadas.push(nova);
      }
    } else if (this.op === 'update') {
      for (const l of tabela.filter(this.casa)) {
        const nova = { ...l, ...(this.payload as Linha) };
        if (this.banco.violaUnica(this.tabela, nova, l)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        Object.assign(l, this.payload);
        afetadas.push(l);
      }
    } else if (this.op === 'upsert') {
      const p = this.payload as Linha;
      const existente = tabela.find((l) => this.onConflict.every((c) => l[c] === p[c]));
      if (existente) Object.assign(existente, p);
      else tabela.push({ id: randomUUID(), ...p });
      afetadas = [existente ?? tabela[tabela.length - 1]!];
    } else {
      afetadas = tabela.filter(this.casa);
      this.banco.tabelas[this.tabela] = tabela.filter((l) => !this.casa(l));
    }

    const devolve = this.op === 'select' || this.retornar;
    const dados = afetadas.map((l) => ({ ...l }));
    if (this.modo === 'lista') return { data: devolve ? dados : null, error: null };
    if (dados.length > 1) return { data: null, error: { code: 'PGRST116', message: 'mais de uma linha' } };
    if (dados.length === 0 && this.modo === 'single') return { data: null, error: { code: 'PGRST116', message: 'nenhuma linha' } };
    return { data: dados[0] ?? null, error: null };
  }
}
