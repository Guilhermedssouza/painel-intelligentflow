// Banco em memória que imita o pedaço do supabase-js (PostgREST) usado em src/db.ts.
// Igual ao worker de verdade, NÃO tem RLS: se alguma consulta esquecer o filtro de account_id,
// o teste de isolamento enxerga a linha da outra conta e falha.

import { randomUUID } from 'node:crypto';

type Linha = Record<string, unknown>;
type Filtro = { col: string; op: 'eq' | 'neq' | 'in' | 'gte' | 'gt' | 'lt' | 'lte' | 'is'; valor: unknown };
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
    smart_links: [['slug']],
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

  /** Funções SQL (rpc) que o teste registra; cada chamada fica anotada para conferir quantas consultas a rota fez. */
  funcoes: Record<string, (args: Record<string, unknown>, banco: BancoFalso) => unknown> = {};
  rpcChamadas: { nome: string; args: Record<string, unknown> }[] = [];
  async rpc(nome: string, args: Record<string, unknown> = {}): Promise<{ data: unknown; error: Erro }> {
    this.rpcChamadas.push({ nome, args });
    const f = this.funcoes[nome];
    if (!f) return { data: null, error: { code: '42883', message: `function ${nome} does not exist` } };
    return { data: f(args, this), error: null };
  }

  /** Índices únicos PARCIAIS (where …), como automation_runs_uma_por_vez da 0007. */
  unicasParciais: Record<string, { cols: string[]; onde: (l: Linha) => boolean }[]> = {
    automation_runs: [{ cols: ['automation_id'], onde: (l) => l.status === 'rodando' }],
    alerts: [{ cols: ['account_id', 'code'], onde: (l) => l.resolved_at == null }],
  };

  violaUnica(tabela: string, linha: Linha, ignorar?: Linha): boolean {
    const parcial = (this.unicasParciais[tabela] ?? []).some(
      (u) => u.onde(linha) && this.linhas(tabela).some((o) => o !== ignorar && u.onde(o) && u.cols.every((c) => o[c] === linha[c])),
    );
    if (parcial) return true;
    return (this.unicas[tabela] ?? []).some((cols) =>
      this.linhas(tabela).some((o) => o !== ignorar && cols.every((c) => o[c] === linha[c])),
    );
  }
}

type Resultado = { data: unknown; error: Erro; count?: number | null };

class Consulta implements PromiseLike<Resultado> {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private filtros: Filtro[] = [];
  private payload: Linha | Linha[] | null = null;
  private onConflict: string[] = [];
  private ordem: string | null = null;
  private ordemAsc = true;
  private limite: number | null = null;
  private faixa: [number, number] | null = null;
  private contar = false;
  private modo: 'lista' | 'single' | 'maybeSingle' = 'lista';
  private retornar = false;

  constructor(
    private readonly banco: BancoFalso,
    private readonly tabela: string,
  ) {}

  select(_cols?: string, opcoes?: { count?: string; head?: boolean }) {
    if (this.op !== 'select') this.retornar = true;
    if (opcoes?.count) this.contar = true;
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
  is(col: string, valor: null | boolean) {
    this.filtros.push({ col, op: 'is', valor });
    return this;
  }
  in(col: string, valores: unknown[]) {
    this.filtros.push({ col, op: 'in', valor: valores });
    return this;
  }
  gte(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'gte', valor });
    return this;
  }
  gt(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'gt', valor });
    return this;
  }
  lt(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'lt', valor });
    return this;
  }
  lte(col: string, valor: unknown) {
    this.filtros.push({ col, op: 'lte', valor });
    return this;
  }
  range(de: number, ate: number) {
    this.faixa = [de, ate];
    return this;
  }
  order(col: string, opcoes?: { ascending?: boolean }) {
    this.ordem = col;
    this.ordemAsc = opcoes?.ascending ?? true;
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

  private casa = (l: Linha) =>
    this.filtros.every((f) => {
      const v = l[f.col];
      switch (f.op) {
        case 'eq':
          return v === f.valor;
        case 'neq':
          return v !== f.valor;
        case 'in':
          return (f.valor as unknown[]).includes(v);
        case 'is':
          return f.valor === null ? v === null || v === undefined : v === f.valor;
        // timestamps ISO comparam como texto; números como número
        case 'gte':
          return v != null && (v as string | number) >= (f.valor as string | number);
        case 'gt':
          return v != null && (v as string | number) > (f.valor as string | number);
        case 'lt':
          return v != null && (v as string | number) < (f.valor as string | number);
        case 'lte':
          return v != null && (v as string | number) <= (f.valor as string | number);
      }
    });

  private executar(): Resultado {
    this.banco.consultas.push({ tabela: this.tabela, op: this.op, filtros: [...this.filtros] });
    for (const f of this.filtros) {
      if (this.banco.colunasUuid.has(f.col) && typeof f.valor === 'string' && !UUID.test(f.valor)) {
        return { data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } };
      }
    }
    const tabela = this.banco.linhas(this.tabela);
    let afetadas: Linha[] = [];
    let totalSemFaixa: number | null = null;

    if (this.op === 'select') {
      afetadas = tabela.filter(this.casa);
      if (this.ordem) {
        const sinal = this.ordemAsc ? 1 : -1;
        afetadas.sort((a, b) => sinal * String(a[this.ordem!]).localeCompare(String(b[this.ordem!])));
      }
      totalSemFaixa = afetadas.length;
      if (this.faixa) afetadas = afetadas.slice(this.faixa[0], this.faixa[1] + 1);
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
    if (this.modo === 'lista') return { data: devolve ? dados : null, error: null, count: this.contar ? totalSemFaixa : null };
    if (dados.length > 1) return { data: null, error: { code: 'PGRST116', message: 'mais de uma linha' } };
    if (dados.length === 0 && this.modo === 'single') return { data: null, error: { code: 'PGRST116', message: 'nenhuma linha' } };
    return { data: dados[0] ?? null, error: null };
  }
}
