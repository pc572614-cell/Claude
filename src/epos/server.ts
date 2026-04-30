import express from 'express';
import cors from 'cors';
import { initSchema } from './db/schema.js';

// Route modules
import operatorRoutes from './modules/operators/routes.js';
import productRoutes from './modules/products/routes.js';
import transactionRoutes from './modules/transactions/routes.js';
import deliveryRoutes from './modules/deliveries/routes.js';
import hireRoutes from './modules/hire/routes.js';
import transferRoutes from './modules/transfers/routes.js';
import reportRoutes from './modules/reports/routes.js';
import magentoRoutes from './modules/magento/routes.js';

export function createApp(): express.Application {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  // ── Health check ───────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', system: 'Hollywood EPOS', version: '1.0.0' });
  });

  // ── API routes ─────────────────────────────────────────────────────────────
  const api = express.Router();

  api.use(operatorRoutes);    // POST /auth/login, CRUD /operators, GET /shops, GET /tills
  api.use(productRoutes);     // CRUD /products, /categories, /suppliers, POST /stock/adjust
  api.use(transactionRoutes); // POST /transactions, GET /transactions, refunds, hold/recall, layaway, payout
  api.use(deliveryRoutes);    // CRUD /deliveries, GET /deliveries/lookup/:barcode
  api.use(hireRoutes);        // CRUD /hire, /hire/:id/return, /hire/:id/forfeit
  api.use(transferRoutes);    // CRUD /transfers, dispatch/receive/cancel
  api.use(reportRoutes);      // GET /reports/*
  api.use(magentoRoutes);     // GET/POST /magento/*

  app.use('/api', api);

  // ── 404 handler ───────────────────────────────────────────────────────────
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // ── Error handler ─────────────────────────────────────────────────────────
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[EPOS Error]', err.message);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

export function initialiseDatabase(): void {
  initSchema();
  console.log('[EPOS] Database initialised');
}
