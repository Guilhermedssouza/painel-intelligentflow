// HMAC da licença e geração com bytes aleatórios de verdade. O texto da licença só existe em memória, durante a requisição.

import { createHmac, randomBytes } from 'node:crypto';
import { gerarLicenca } from '@intelligentflow/core';

/** HMAC-SHA256 (hex, 64 caracteres) da licença na forma canônica. Sem a chave do ambiente não dá para conferir um palpite. */
export function hashLicenca(chave: string, canonica: string): string {
  return createHmac('sha256', chave).update(canonica, 'utf8').digest('hex');
}

export function novaLicenca(): string {
  return gerarLicenca((n) => randomBytes(n));
}
