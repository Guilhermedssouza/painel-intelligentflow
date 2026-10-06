import { criarServidor } from './server';

const porta = Number(process.env.PORT ?? 3000);
const versao = process.env.APP_VERSION ?? 'dev';

const servidor = criarServidor(versao);
servidor.listen(porta, '0.0.0.0', () => {
  console.log(`[worker] ouvindo na porta ${porta} (versão ${versao})`);
});

function encerrar(sinal: string) {
  console.log(`[worker] ${sinal} recebido, encerrando`);
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
