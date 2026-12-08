import { getDb } from '../../db/connection.js';
import type { Delivery, DeliveryLine } from '../../types/index.js';
import type { CreateProductInput } from '../products/service.js';
import { createProduct } from '../products/service.js';

export interface DeliveryWithLines extends Delivery {
  lines: (DeliveryLine & { product_name: string; sku: string; size?: string })[];
}

// ── Create delivery ────────────────────────────────────────────────────────────
export interface CreateDeliveryInput {
  supplier_id?: number;
  supplier_name: string;
  shop_id: number;
  invoice_ref?: string;
  notes?: string;
  operator_id: number;
  lines: {
    product_id?: number;
    new_product?: CreateProductInput;
    variant_id?: number;
    qty_received: number;
    cost_price?: number;
  }[];
}

export function createDelivery(input: CreateDeliveryInput): DeliveryWithLines {
  const db = getDb();

  const dr = db.prepare(
    `INSERT INTO deliveries (supplier_id, supplier_name, shop_id, operator_id, invoice_ref, notes, status)
     VALUES (?, ?, ?, ?, ?, ?, 'draft')`
  ).run(
    input.supplier_id ?? null,
    input.supplier_name,
    input.shop_id,
    input.operator_id,
    input.invoice_ref ?? null,
    input.notes ?? null,
  );

  const deliveryId = Number(dr.lastInsertRowid);
  const shopRow = db
    .prepare('SELECT code FROM shops WHERE shop_id = ?')
    .get(input.shop_id) as { code: 'CLW' | 'POOLE' } | undefined;
  const shopCol = shopRow?.code === 'POOLE' ? 'stock_poole' : 'stock_clw';

  const insLine = db.prepare(
    `INSERT INTO delivery_lines (delivery_id, product_id, variant_id, qty_received, cost_price)
     VALUES (?, ?, ?, ?, ?)`
  );

  let totalCost = 0;

  for (const line of input.lines) {
    let productId = line.product_id;

    if (!productId && line.new_product) {
      const created = createProduct(line.new_product);
      productId = created.product_id;
    }
    if (!productId) continue;

    let variantId = line.variant_id ?? null;
    if (!variantId) {
      const v = db
        .prepare('SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1')
        .get(productId) as { variant_id: number } | undefined;
      variantId = v?.variant_id ?? null;
    }

    insLine.run(deliveryId, productId, variantId, line.qty_received, line.cost_price ?? null);

    // Add stock to the receiving shop
    if (variantId) {
      db.prepare(`UPDATE product_variants SET ${shopCol} = ${shopCol} + ? WHERE variant_id = ?`)
        .run(line.qty_received, variantId);
    }

    db.prepare("UPDATE products SET updated_at = datetime('now') WHERE product_id = ?").run(productId);

    if (line.cost_price) totalCost += line.qty_received * line.cost_price;
  }

  // Update total cost and mark complete
  db.prepare('UPDATE deliveries SET total_cost = ?, status = ? WHERE delivery_id = ?')
    .run(Math.round(totalCost * 100) / 100, 'complete', deliveryId);

  return getDeliveryById(deliveryId)!;
}

export function getDeliveryById(id: number): DeliveryWithLines | null {
  const db = getDb();
  const delivery = db
    .prepare('SELECT * FROM deliveries WHERE delivery_id = ?')
    .get(id) as Delivery | undefined;
  if (!delivery) return null;

  const lines = db.prepare(
    `SELECT dl.*, p.name AS product_name, p.sku, pv.size
     FROM delivery_lines dl
     JOIN products p ON dl.product_id = p.product_id
     LEFT JOIN product_variants pv ON dl.variant_id = pv.variant_id
     WHERE dl.delivery_id = ?`
  ).all(id) as (DeliveryLine & { product_name: string; sku: string; size?: string })[];

  return { ...delivery, lines };
}

export interface DeliveryQuery {
  shop_id?: number;
  supplier_id?: number;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

export function listDeliveries(q: DeliveryQuery = {}): Delivery[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q.shop_id) { conditions.push('d.shop_id = ?'); params.push(q.shop_id); }
  if (q.supplier_id) { conditions.push('d.supplier_id = ?'); params.push(q.supplier_id); }
  if (q.date_from) { conditions.push('d.datetime >= ?'); params.push(q.date_from); }
  if (q.date_to) { conditions.push('d.datetime <= ?'); params.push(q.date_to); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = q.limit ?? 50;
  const offset = q.offset ?? 0;

  return db.prepare(
    `SELECT d.*, o.name AS operator_name, s.name AS shop_name
     FROM deliveries d
     JOIN operators o ON d.operator_id = o.operator_id
     JOIN shops s ON d.shop_id = s.shop_id
     ${where}
     ORDER BY d.datetime DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as Delivery[];
}

// Scan a barcode during booking-on: returns existing product or null
export function lookupProductForBookingOn(barcode: string) {
  const db = getDb();
  const product = db.prepare(
    `SELECT p.*, c.name AS category_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.category_id
     WHERE p.barcode = ? OR EXISTS (
       SELECT 1 FROM product_variants pv WHERE pv.product_id = p.product_id AND pv.barcode_variant = ?
     )`
  ).get(barcode, barcode);
  if (!product) return null;

  const variants = db.prepare(
    'SELECT * FROM product_variants WHERE product_id = ?'
  ).all((product as { product_id: number }).product_id);

  return { ...product, variants };
}
