import { pino } from 'pino';
import { loadConfig } from './config.js';
import { buildContainer } from './container.js';

const config = loadConfig();
const logger = pino({
  level: config.logLevel,
  ...(config.logPretty ? { transport: { target: 'pino-pretty' } } : {}),
  redact: ['req.headers.authorization', '*.apiKey', '*.peyApiKey', '*.peyWebhookSecret', '*.adminToken'],
});

const { app, db } = buildContainer(config, logger);
const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      mode: config.peyMode,
      publicBaseUrl: config.publicBaseUrl,
      confirm: config.confirmTransactions,
    },
    `Arranca escuchando en http://localhost:${config.port}`,
  );
  if (config.peyMode === 'simulator') {
    logger.warn(
      'Modo SIMULADOR: no se mueve dinero real. Token del negocio de desarrollo: dev-admin-token-arranca',
    );
  }
});

function shutdown(signal: string) {
  logger.info({ signal }, 'apagando');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
