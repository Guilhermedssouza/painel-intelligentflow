import { createServer, type Server } from 'node:http';

const iniciadoEm = Date.now();

export function criarServidor(versao: string): Server {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      const corpo = JSON.stringify({
        ok: true,
        servico: 'intelligentflow-worker',
        versao,
        uptime_s: Math.round((Date.now() - iniciadoEm) / 1000),
        agora: new Date().toISOString(),
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(corpo);
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, erro: 'rota não encontrada' }));
  });
}
