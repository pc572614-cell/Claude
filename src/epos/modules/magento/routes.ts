import { Router } from 'express';
import { getDb } from '../../db/connection.js';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireAdmin, requireManager } from '../../middleware/permissions.js';
import * as bridge from './bridge.js';

const router = Router();

// ── Sync health & dashboard ───────────────────────────────────────────────────
router.get('/magento/health', requireAuth, requireBackOffice, (_req, res) => {
  res.json(bridge.getSyncHealth());
});

// ── Sync log ──────────────────────────────────────────────────────────────────
router.get('/magento/log', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const db = getDb();
  const { limit, product_id, status } = req.query;
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (product_id) { conditions.push('product_id = ?'); params.push(Number(product_id)); }
  if (status) { conditions.push('status = ?'); params.push(status); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(
    `SELECT ml.*, p.name AS product_name, p.sku
     FROM magento_sync_log ml
     LEFT JOIN products p ON ml.product_id = p.product_id
     ${where}
     ORDER BY ml.timestamp DESC
     LIMIT ?`
  ).all(...params, limit ? Number(limit) : 100);
  res.json(rows);
});

// ── Online order fulfilment queue ─────────────────────────────────────────────
router.get('/magento/orders', requireAuth, requireBackOffice, (req, res) => {
  const db = getDb();
  const { status } = req.query;
  const sql = status
    ? 'SELECT * FROM magento_orders WHERE status = ? ORDER BY order_date DESC'
    : 'SELECT * FROM magento_orders ORDER BY order_date DESC';
  const rows = status ? db.prepare(sql).all(status) : db.prepare(sql).all();
  res.json(rows);
});

router.get('/magento/orders/:id', requireAuth, requireBackOffice, (req, res) => {
  const db = getDb();
  const order = db
    .prepare('SELECT * FROM magento_orders WHERE order_id = ?')
    .get(Number(req.params.id));
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json(order);
});

// Mark order as picked
router.post('/magento/orders/:id/pick', requireAuth, requireBackOffice, (req, res) => {
  const db = getDb();
  db.prepare(
    "UPDATE magento_orders SET status = 'picked', picked_by = ? WHERE order_id = ? AND status = 'pending'"
  ).run(req.operator!.operator_id, Number(req.params.id));
  const order = db.prepare('SELECT * FROM magento_orders WHERE order_id = ?').get(Number(req.params.id));
  res.json(order);
});

// Mark order as dispatched
router.post('/magento/orders/:id/dispatch', requireAuth, requireBackOffice, requireManager, async (req, res) => {
  const db = getDb();
  const { tracking_number } = req.body as { tracking_number?: string };
  const order = db
    .prepare('SELECT * FROM magento_orders WHERE order_id = ?')
    .get(Number(req.params.id)) as { magento_order_id: string; status: string } | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  db.prepare(
    "UPDATE magento_orders SET status = 'dispatched', dispatched_by = ?, dispatched_at = datetime('now'), tracking_number = ? WHERE order_id = ?"
  ).run(req.operator!.operator_id, tracking_number ?? null, Number(req.params.id));

  // Push status update to Magento asynchronously
  bridge.updateMagentoOrderStatus(order.magento_order_id, 'complete', tracking_number).catch(console.error);

  const updated = db.prepare('SELECT * FROM magento_orders WHERE order_id = ?').get(Number(req.params.id));
  res.json(updated);
});

// Mark click & collect as collected
router.post('/magento/orders/:id/collect', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare(
    "UPDATE magento_orders SET status = 'collected', collected_at = datetime('now') WHERE order_id = ? AND fulfillment_type = 'click_collect'"
  ).run(Number(req.params.id));
  const order = db.prepare('SELECT * FROM magento_orders WHERE order_id = ?').get(Number(req.params.id));
  res.json(order);
});

// ── Manual sync triggers ──────────────────────────────────────────────────────
router.post('/magento/sync/pull', requireAuth, requireBackOffice, requireManager, async (_req, res) => {
  try {
    const imported = await bridge.pullMagentoOrders();
    res.json({ imported });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed' });
  }
});

router.post('/magento/sync/push/:productId', requireAuth, requireBackOffice, requireManager, async (req, res) => {
  try {
    await bridge.pushStockToMagento(Number(req.params.productId));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Push failed' });
  }
});

router.post('/magento/sync/full', requireAuth, requireBackOffice, requireAdmin, async (_req, res) => {
  try {
    const result = await bridge.fullResync();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Full resync failed' });
  }
});

// ── Settings ───────────────────────────────────────────────────────────────────
router.get('/magento/settings', requireAuth, requireBackOffice, requireAdmin, (_req, res) => {
  const db = getDb();
  const keys = [
    'magento_sync_enabled', 'magento_base_url', 'magento_sync_interval_ms',
    'magento_stock_feed', 'magento_show_stock_numbers', 'magento_low_stock_threshold',
  ];
  const settings: Record<string, string> = {};
  for (const key of keys) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    settings[key] = row?.value ?? '';
  }
  // Never expose the API token via this endpoint
  res.json(settings);
});

router.put('/magento/settings', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const db = getDb();
  const allowed = [
    'magento_sync_enabled', 'magento_base_url', 'magento_api_token',
    'magento_sync_interval_ms', 'magento_stock_feed', 'magento_show_stock_numbers',
    'magento_low_stock_threshold',
  ];
  const ups = db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))");
  for (const [k, v] of Object.entries(req.body as Record<string, string>)) {
    if (allowed.includes(k)) ups.run(k, v);
  }
  res.json({ success: true });
});

export default router;
