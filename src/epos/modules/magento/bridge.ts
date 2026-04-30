import axios from 'axios';
import { getDb } from '../../db/connection.js';

interface MagentoStockItem {
  item_id: number;
  product_id: number;
  stock_id: number;
  qty: number;
  is_in_stock: boolean;
}

interface MagentoOrderItem {
  sku: string;
  qty_ordered: number;
  price: number;
  name: string;
}

interface MagentoOrder {
  entity_id: number;
  increment_id: string;
  customer_firstname?: string;
  customer_lastname?: string;
  customer_email?: string;
  created_at: string;
  grand_total: number;
  status: string;
  shipping_description?: string;
  items: MagentoOrderItem[];
  extension_attributes?: {
    shipping_assignments?: { shipping?: { address?: { telephone?: string } } }[];
  };
}

// ── Settings helpers ──────────────────────────────────────────────────────────
function getSetting(key: string): string {
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? '';
}

function getApiConfig() {
  return {
    baseUrl: getSetting('magento_base_url').replace(/\/$/, ''),
    token: getSetting('magento_api_token'),
    enabled: getSetting('magento_sync_enabled') === 'true',
    stockFeed: getSetting('magento_stock_feed') as 'clw' | 'poole' | 'total',
    showNumbers: getSetting('magento_show_stock_numbers') === 'true',
    lowStockThreshold: parseInt(getSetting('magento_low_stock_threshold') || '5', 10),
  };
}

function makeClient(baseUrl: string, token: string) {
  return axios.create({
    baseURL: `${baseUrl}/rest/V1`,
    headers: { Authorization: `Bearer ${token}` },
    timeout: 15000,
  });
}

// ── Push a single product's stock to Magento ──────────────────────────────────
export async function pushStockToMagento(productId: number): Promise<void> {
  const cfg = getApiConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.token) return;

  const db = getDb();
  const product = db.prepare(
    'SELECT magento_product_id, barcode, sku FROM products WHERE product_id = ? AND active = 1'
  ).get(productId) as { magento_product_id: string | null; barcode: string | null; sku: string } | undefined;
  if (!product?.magento_product_id && !product?.barcode) return;

  const stockRow = db.prepare(
    'SELECT SUM(stock_clw) AS clw, SUM(stock_poole) AS poole FROM product_variants WHERE product_id = ?'
  ).get(productId) as { clw: number; poole: number } | undefined;
  if (!stockRow) return;

  let newQty: number;
  if (cfg.stockFeed === 'clw') newQty = stockRow.clw;
  else if (cfg.stockFeed === 'poole') newQty = stockRow.poole;
  else newQty = stockRow.clw + stockRow.poole;

  const magSku = product.magento_product_id ?? product.barcode ?? product.sku;

  try {
    const client = makeClient(cfg.baseUrl, cfg.token);
    const { data: current } = await client.get<{ qty: number }>(`/stockItems/${magSku}`);
    const oldQty = current.qty;

    await client.put(`/products/${magSku}/stockItems/${magSku}`, {
      stockItem: {
        qty: newQty,
        is_in_stock: newQty > 0,
        manage_stock: true,
      },
    });

    db.prepare(
      `INSERT INTO magento_sync_log (product_id, direction, old_qty, new_qty, timestamp, status)
       VALUES (?, 'push', ?, ?, datetime('now'), 'success')`
    ).run(productId, oldQty, newQty);

    db.prepare(
      "UPDATE products SET magento_synced_at = datetime('now') WHERE product_id = ?"
    ).run(productId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.prepare(
      `INSERT INTO magento_sync_log (product_id, direction, old_qty, new_qty, timestamp, status, error_message)
       VALUES (?, 'push', NULL, ?, datetime('now'), 'error', ?)`
    ).run(productId, newQty, msg);
  }
}

// ── Pull pending Magento orders ───────────────────────────────────────────────
export async function pullMagentoOrders(): Promise<number> {
  const cfg = getApiConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.token) return 0;

  const db = getDb();
  const client = makeClient(cfg.baseUrl, cfg.token);

  try {
    const { data } = await client.get<{ items: MagentoOrder[]; total_count: number }>(
      '/orders?searchCriteria[filterGroups][0][filters][0][field]=status&searchCriteria[filterGroups][0][filters][0][value]=pending&searchCriteria[pageSize]=50'
    );

    let imported = 0;
    for (const order of data.items) {
      const existing = db
        .prepare('SELECT order_id FROM magento_orders WHERE magento_order_id = ?')
        .get(String(order.entity_id));
      if (existing) continue;

      const customerName = [order.customer_firstname, order.customer_lastname].filter(Boolean).join(' ') || null;
      const fulfillmentType = order.shipping_description?.toLowerCase().includes('click') ? 'click_collect' : 'delivery';

      db.prepare(
        `INSERT INTO magento_orders
           (magento_order_id, magento_order_number, customer_name, customer_email, order_date, total, status, fulfillment_type, items_json)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      ).run(
        String(order.entity_id),
        order.increment_id,
        customerName,
        order.customer_email ?? null,
        order.created_at,
        order.grand_total,
        fulfillmentType,
        JSON.stringify(order.items),
      );

      // Deduct stock for online sale
      for (const item of order.items) {
        const product = db.prepare(
          'SELECT product_id FROM products WHERE barcode = ? OR sku = ?'
        ).get(item.sku, item.sku) as { product_id: number } | undefined;
        if (!product) continue;

        const variant = db.prepare(
          'SELECT variant_id, stock_clw, stock_poole FROM product_variants WHERE product_id = ? LIMIT 1'
        ).get(product.product_id) as { variant_id: number; stock_clw: number; stock_poole: number } | undefined;
        if (!variant) continue;

        const qty = Math.round(item.qty_ordered);
        if (cfg.stockFeed === 'poole') {
          db.prepare('UPDATE product_variants SET stock_poole = MAX(0, stock_poole - ?) WHERE variant_id = ?').run(qty, variant.variant_id);
        } else {
          db.prepare('UPDATE product_variants SET stock_clw = MAX(0, stock_clw - ?) WHERE variant_id = ?').run(qty, variant.variant_id);
        }

        db.prepare(
          `INSERT INTO magento_sync_log (product_id, direction, old_qty, new_qty, magento_order_id, timestamp, status)
           VALUES (?, 'pull', ?, ?, ?, datetime('now'), 'success')`
        ).run(
          product.product_id,
          cfg.stockFeed === 'poole' ? variant.stock_poole : variant.stock_clw,
          Math.max(0, (cfg.stockFeed === 'poole' ? variant.stock_poole : variant.stock_clw) - qty),
          String(order.entity_id),
        );
      }

      imported++;
    }
    return imported;
  } catch (err) {
    console.error('[Magento Bridge] pullMagentoOrders error:', err instanceof Error ? err.message : err);
    return 0;
  }
}

// ── Update order status on Magento ────────────────────────────────────────────
export async function updateMagentoOrderStatus(
  magentoOrderId: string,
  status: 'complete' | 'processing',
  trackingNumber?: string
): Promise<void> {
  const cfg = getApiConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.token) return;

  const client = makeClient(cfg.baseUrl, cfg.token);
  try {
    await client.post(`/orders/${magentoOrderId}/ship`, {
      notify: true,
      tracks: trackingNumber ? [{ track_number: trackingNumber, title: 'Royal Mail', carrier_code: 'custom' }] : [],
    });
  } catch (err) {
    console.error('[Magento Bridge] updateMagentoOrderStatus error:', err instanceof Error ? err.message : err);
  }
}

// ── Full resync: push all product stock to Magento ────────────────────────────
export async function fullResync(): Promise<{ pushed: number; errors: number }> {
  const db = getDb();
  const products = db
    .prepare("SELECT product_id FROM products WHERE active = 1 AND (magento_product_id IS NOT NULL OR barcode IS NOT NULL)")
    .all() as { product_id: number }[];

  let pushed = 0, errors = 0;
  for (const { product_id } of products) {
    try {
      await pushStockToMagento(product_id);
      pushed++;
    } catch {
      errors++;
    }
    // Small delay to avoid hammering the API
    await new Promise((r) => setTimeout(r, 50));
  }
  return { pushed, errors };
}

// ── Background sync loop ──────────────────────────────────────────────────────
let syncTimer: ReturnType<typeof setInterval> | null = null;

export function startSyncLoop(): void {
  const db = getDb();
  const intervalMs = parseInt(getSetting('magento_sync_interval_ms') || '60000', 10);

  if (syncTimer) clearInterval(syncTimer);

  syncTimer = setInterval(async () => {
    const cfg = getApiConfig();
    if (!cfg.enabled) return;

    try {
      const imported = await pullMagentoOrders();
      if (imported > 0) {
        console.log(`[Magento Bridge] Imported ${imported} new order(s)`);
      }

      // Push stock for recently changed products
      const recentlyChanged = db.prepare(
        "SELECT DISTINCT product_id FROM products WHERE updated_at >= datetime('now', '-2 minutes') AND active = 1"
      ).all() as { product_id: number }[];

      for (const { product_id } of recentlyChanged) {
        await pushStockToMagento(product_id);
      }
    } catch (err) {
      console.error('[Magento Bridge] Sync loop error:', err instanceof Error ? err.message : err);
    }
  }, intervalMs);

  console.log(`[Magento Bridge] Sync loop started (interval: ${intervalMs}ms)`);
}

export function stopSyncLoop(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

// ── Sync health ───────────────────────────────────────────────────────────────
export function getSyncHealth() {
  const db = getDb();
  const cfg = getApiConfig();

  const recentErrors = (db.prepare(
    "SELECT COUNT(*) AS n FROM magento_sync_log WHERE status = 'error' AND timestamp >= datetime('now', '-1 hour')"
  ).get() as { n: number }).n;

  const lastSuccess = (db.prepare(
    "SELECT MAX(timestamp) AS ts FROM magento_sync_log WHERE status = 'success'"
  ).get() as { ts: string | null }).ts;

  const pendingOrders = (db.prepare(
    "SELECT COUNT(*) AS n FROM magento_orders WHERE status = 'pending'"
  ).get() as { n: number }).n;

  return {
    enabled: cfg.enabled,
    base_url: cfg.baseUrl,
    stock_feed: cfg.stockFeed,
    recent_errors: recentErrors,
    last_successful_sync: lastSuccess,
    pending_orders: pendingOrders,
    sync_active: syncTimer !== null,
  };
}
