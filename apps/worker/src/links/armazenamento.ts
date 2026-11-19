// Armazenamento das imagens das Páginas Ponte (Supabase Storage, bucket público bridge-images, migration 0037).
// Só o worker escreve (service_role). O que entra aqui já foi conferido por validarEnvioImagem (tipo real e tamanho).

import { BUCKET_IMAGENS_PONTE } from '@intelligentflow/core';

export interface ObjetoImagem {
  caminho: string;
  criadoEm: string;
}

export interface ArmazenamentoImagens {
  /** URL do projeto Supabase: serve para reconhecer as imagens NOSSAS entre os links colados à mão. */
  supabaseUrl: string;
  /** Guarda o arquivo e devolve a URL pública. */
  enviar(caminho: string, bytes: Uint8Array, tipo: string): Promise<string>;
  /** Arquivos da pasta da conta (até 100). */
  listar(contaId: string): Promise<ObjetoImagem[]>;
  remover(caminho: string): Promise<void>;
}

/** Subconjunto do cliente do Supabase que usamos (o teste troca por uma memória). */
interface ClienteStorage {
  storage: {
    from(bucket: string): {
      upload(caminho: string, corpo: Uint8Array, opcoes: { contentType: string; upsert: boolean; cacheControl: string }): PromiseLike<{ error: { message: string } | null }>;
      getPublicUrl(caminho: string): { data: { publicUrl: string } };
      list(pasta: string, opcoes: { limit: number; sortBy: { column: string; order: string } }): PromiseLike<{ data: { name: string; created_at?: string | null }[] | null; error: { message: string } | null }>;
      remove(caminhos: string[]): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

export function criarArmazenamentoSupabase(cliente: ClienteStorage, supabaseUrl: string): ArmazenamentoImagens {
  const bucket = () => cliente.storage.from(BUCKET_IMAGENS_PONTE);
  return {
    supabaseUrl,
    async enviar(caminho, bytes, tipo) {
      // O nome do arquivo é único (uuid), então a imagem nunca muda de conteúdo: cache longo é seguro.
      const r = await bucket().upload(caminho, bytes, { contentType: tipo, upsert: false, cacheControl: '31536000' });
      if (r.error) throw new Error(`Storage: ${r.error.message}`);
      return bucket().getPublicUrl(caminho).data.publicUrl;
    },
    async listar(contaId) {
      const r = await bucket().list(contaId, { limit: 100, sortBy: { column: 'created_at', order: 'asc' } });
      if (r.error) throw new Error(`Storage: ${r.error.message}`);
      return (r.data ?? []).map((o) => ({ caminho: `${contaId}/${o.name}`, criadoEm: o.created_at ?? '' }));
    },
    async remover(caminho) {
      const r = await bucket().remove([caminho]);
      if (r.error) throw new Error(`Storage: ${r.error.message}`);
    },
  };
}
