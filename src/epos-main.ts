import 'dotenv/config';
import { createApp, initialiseDatabase } from './epos/server.js';
import { startSyncLoop } from './epos/modules/magento/bridge.js';
import { closeDb } from './epos/db/connection.js';
import { markOverdueHires } from './epos/modules/hire/service.js';

const PORT = parseInt(process.env.EPOS_PORT ?? '3000', 10);
const HOST = process.env.EPOS_HOST ?? '0.0.0.0';

const BANNER = `
╔══════════════════════════════════════════════════════════════╗
║          Hollywood Fancy Dress — EPOS & Stock System         ║
║                     Version 1.0.0                            ║
╚══════════════════════════════════════════════════════════════╝
`;

async function main() {
  console.log(BANNER);

  // Initialise SQLite database + run schema migrations
  initialiseDatabase();

  // Mark any hires that have passed their return date as overdue
  const overdueCount = markOverdueHires();
  if (overdueCount > 0) {
    console.log(`[EPOS] Marked ${overdueCount} hire record(s) as overdue`);
  }

  // Start Magento sync loop if enabled
  const syncEnabled = process.env.MAGENTO_SYNC_ENABLED === 'true';
  if (syncEnabled) {
    startSyncLoop();
  } else {
    console.log('[Magento Bridge] Sync disabled — enable via settings or MAGENTO_SYNC_ENABLED=true');
  }

  const app = createApp();

  const server = app.listen(PORT, HOST, () => {
    console.log(`[EPOS] Server running on http://${HOST}:${PORT}`);
    console.log('[EPOS] API base: /api');
    console.log('[EPOS] Health:   GET /health');
    console.log('[EPOS] Login:    POST /api/auth/login');
    console.log('');
    console.log('[EPOS] Default admin PIN: 1234 (change on first login)');
  });

  // ── Graceful shutdown ──────────────────────────────────────────────────────
  function shutdown(signal: string) {
    console.log(`\n[EPOS] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      closeDb();
      console.log('[EPOS] Server closed. Goodbye.');
      process.exit(0);
    });
    // Force close after 10s if graceful shutdown hangs
    setTimeout(() => {
      console.error('[EPOS] Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[EPOS] Fatal startup error:', err);
  process.exit(1);
});
