import { getDb } from '../../db/connection.js';
import type {
  Product,
  ProductVariant,
  ProductWithVariants,
  StockAdjustment,
  AdjustmentReason,
} from '../../types/index.js';

type RawProduct = Omit<Product, 'hire_flag' | 'active'> & {
  hire_flag: number;
  active: number;
  category_name?: string;
  supplier_name?: string;
};

type RawVariant = Omit<ProductVariant, never>;

function normProduct(r: RawProduct): Product {
  return { ...r, hire_flag: r.hire_flag === 1, active: r.active === 1 };
}

// ── SKU generation ───────────────────────────────────────────────────────────
function nextSku(): string {
  const db = getDb();
  const row = db
    .prepare("SELECT sku FROM products ORDER BY CAST(SUBSTR(sku, 4) AS INTEGER) DESC LIMIT 1")
    .get() as { sku: string } | undefined;
  if (!row) return 'HFD00001';
  const n = parseInt(row.sku.replace(/\D/g, ''), 10);
  return `HFD${String(n + 1).padStart(5, '0')}`;
}

// ── Read operations ──────────────────────────────────────────────────────────
export function getProductById(id: number): ProductWithVariants | null {
  const db = getDb();
  const row = db.prepare(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.category_id
     LEFT JOIN suppliers s  ON p.supplier_id  = s.supplier_id
     WHERE p.product_id = ?`
  ).get(id) as RawProduct | undefined;
  if (!row) return null;

  const variants = db
    .prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY size')
    .all(id) as RawVariant[];

  return { ...normProduct(row), variants };
}

export function getProductByBarcode(barcode: string): ProductWithVariants | null {
  const db = getDb();
  // Check product-level barcode first
  const row = db.prepare(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.category_id
     LEFT JOIN suppliers s  ON p.supplier_id  = s.supplier_id
     WHERE p.barcode = ?`
  ).get(barcode) as RawProduct | undefined;

  if (row) {
    const variants = db
      .prepare('SELECT * FROM product_variants WHERE product_id = ?')
      .all(row.product_id) as RawVariant[];
    return { ...normProduct(row), variants };
  }

  // Check variant-level barcode
  const variant = db
    .prepare('SELECT product_id FROM product_variants WHERE barcode_variant = ?')
    .get(barcode) as { product_id: number } | undefined;

  return variant ? getProductById(variant.product_id) : null;
}

export interface ProductSearchOptions {
  query?: string;
  category_id?: number;
  supplier_id?: number;
  hire_flag?: boolean;
  active_only?: boolean;
  low_stock_shop?: 'CLW' | 'POOLE';
  zero_stock?: boolean;
  limit?: number;
  offset?: number;
}

export function searchProducts(opts: ProductSearchOptions = {}): ProductWithVariants[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (opts.active_only !== false) { conditions.push('p.active = 1'); }
  if (opts.category_id) { conditions.push('p.category_id = ?'); params.push(opts.category_id); }
  if (opts.supplier_id) { conditions.push('p.supplier_id = ?'); params.push(opts.supplier_id); }
  if (opts.hire_flag !== undefined) { conditions.push('p.hire_flag = ?'); params.push(opts.hire_flag ? 1 : 0); }
  if (opts.query) {
    conditions.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)');
    const q = `%${opts.query}%`;
    params.push(q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;

  const rows = db.prepare(
    `SELECT p.*, c.name AS category_name, s.name AS supplier_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.category_id
     LEFT JOIN suppliers s  ON p.supplier_id  = s.supplier_id
     ${where}
     ORDER BY p.name
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as RawProduct[];

  return rows.map((row) => {
    const variants = db
      .prepare('SELECT * FROM product_variants WHERE product_id = ?')
      .all(row.product_id) as RawVariant[];
    return { ...normProduct(row), variants };
  });
}

// ── Write operations ─────────────────────────────────────────────────────────
export interface CreateProductInput {
  barcode?: string;
  name: string;
  description?: string;
  category_id?: number;
  price: number;
  cost_price?: number;
  vat_rate?: number;
  supplier_id?: number;
  hire_flag?: boolean;
  variants?: { size?: string; colour?: string; barcode_variant?: string; stock_clw?: number; stock_poole?: number; reorder_point?: number }[];
}

export function createProduct(input: CreateProductInput): ProductWithVariants {
  const db = getDb();
  const sku = nextSku();

  const result = db.prepare(
    `INSERT INTO products (sku, barcode, name, description, category_id, price, cost_price, vat_rate, supplier_id, hire_flag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sku,
    input.barcode ?? null,
    input.name,
    input.description ?? null,
    input.category_id ?? null,
    input.price,
    input.cost_price ?? null,
    input.vat_rate ?? 20.0,
    input.supplier_id ?? null,
    input.hire_flag ? 1 : 0,
  );

  const productId = Number(result.lastInsertRowid);

  if (input.variants && input.variants.length > 0) {
    const insV = db.prepare(
      `INSERT INTO product_variants (product_id, size, colour, barcode_variant, stock_clw, stock_poole, reorder_point)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const v of input.variants) {
      insV.run(productId, v.size ?? null, v.colour ?? null, v.barcode_variant ?? null, v.stock_clw ?? 0, v.stock_poole ?? 0, v.reorder_point ?? 5);
    }
  } else {
    // Single variant (no size)
    db.prepare(
      `INSERT INTO product_variants (product_id, stock_clw, stock_poole) VALUES (?, 0, 0)`
    ).run(productId);
  }

  return getProductById(productId)!;
}

export interface UpdateProductInput {
  barcode?: string | null;
  name?: string;
  description?: string | null;
  category_id?: number | null;
  price?: number;
  cost_price?: number | null;
  vat_rate?: number;
  supplier_id?: number | null;
  hire_flag?: boolean;
  active?: boolean;
  magento_product_id?: string | null;
}

export function updateProduct(id: number, input: UpdateProductInput): ProductWithVariants | null {
  const db = getDb();
  const fields: string[] = ['updated_at = datetime(\'now\')'];
  const values: unknown[] = [];

  if (input.barcode !== undefined) { fields.push('barcode = ?'); values.push(input.barcode); }
  if (input.name !== undefined) { fields.push('name = ?'); values.push(input.name); }
  if (input.description !== undefined) { fields.push('description = ?'); values.push(input.description); }
  if (input.category_id !== undefined) { fields.push('category_id = ?'); values.push(input.category_id); }
  if (input.price !== undefined) { fields.push('price = ?'); values.push(input.price); }
  if (input.cost_price !== undefined) { fields.push('cost_price = ?'); values.push(input.cost_price); }
  if (input.vat_rate !== undefined) { fields.push('vat_rate = ?'); values.push(input.vat_rate); }
  if (input.supplier_id !== undefined) { fields.push('supplier_id = ?'); values.push(input.supplier_id); }
  if (input.hire_flag !== undefined) { fields.push('hire_flag = ?'); values.push(input.hire_flag ? 1 : 0); }
  if (input.active !== undefined) { fields.push('active = ?'); values.push(input.active ? 1 : 0); }
  if (input.magento_product_id !== undefined) { fields.push('magento_product_id = ?'); values.push(input.magento_product_id); }

  values.push(id);
  db.prepare(`UPDATE products SET ${fields.join(', ')} WHERE product_id = ?`).run(...values);
  return getProductById(id);
}

// ── Variant operations ───────────────────────────────────────────────────────
export function upsertVariant(
  productId: number,
  data: { size?: string; colour?: string; barcode_variant?: string; reorder_point?: number }
): ProductVariant {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM product_variants WHERE product_id = ? AND size IS ? AND colour IS ?')
    .get(productId, data.size ?? null, data.colour ?? null) as RawVariant | undefined;

  if (existing) {
    db.prepare('UPDATE product_variants SET barcode_variant = ?, reorder_point = ? WHERE variant_id = ?')
      .run(data.barcode_variant ?? existing.barcode_variant, data.reorder_point ?? existing.reorder_point, existing.variant_id);
    return db.prepare('SELECT * FROM product_variants WHERE variant_id = ?').get(existing.variant_id) as RawVariant;
  }

  const r = db.prepare(
    `INSERT INTO product_variants (product_id, size, colour, barcode_variant, reorder_point)
     VALUES (?, ?, ?, ?, ?)`
  ).run(productId, data.size ?? null, data.colour ?? null, data.barcode_variant ?? null, data.reorder_point ?? 5);

  return db.prepare('SELECT * FROM product_variants WHERE variant_id = ?').get(r.lastInsertRowid) as RawVariant;
}

// ── Stock adjustment ─────────────────────────────────────────────────────────
export function adjustStock(
  productId: number,
  variantId: number,
  shopCode: 'CLW' | 'POOLE',
  newQty: number,
  reason: AdjustmentReason,
  operatorId: number,
  shopId: number,
  notes?: string
): StockAdjustment {
  const db = getDb();
  const col = shopCode === 'CLW' ? 'stock_clw' : 'stock_poole';
  const variant = db
    .prepare(`SELECT ${col} AS current_qty FROM product_variants WHERE variant_id = ?`)
    .get(variantId) as { current_qty: number } | undefined;

  if (!variant) throw new Error(`Variant ${variantId} not found`);

  const qtyBefore = variant.current_qty;
  db.prepare(`UPDATE product_variants SET ${col} = ? WHERE variant_id = ?`).run(newQty, variantId);

  const r = db.prepare(
    `INSERT INTO stock_adjustments (product_id, variant_id, shop_id, operator_id, qty_before, qty_after, reason, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(productId, variantId, shopId, operatorId, qtyBefore, newQty, reason, notes ?? null);

  // Touch updated_at on product
  db.prepare("UPDATE products SET updated_at = datetime('now') WHERE product_id = ?").run(productId);

  return db
    .prepare('SELECT * FROM stock_adjustments WHERE adjustment_id = ?')
    .get(r.lastInsertRowid) as StockAdjustment;
}

// ── Bulk price update ────────────────────────────────────────────────────────
export function bulkPriceChange(
  filter: { category_id?: number; supplier_id?: number },
  changeType: 'percent' | 'fixed',
  changeValue: number
): number {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter.category_id) { conditions.push('category_id = ?'); params.push(filter.category_id); }
  if (filter.supplier_id) { conditions.push('supplier_id = ?'); params.push(filter.supplier_id); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const setPriceExpr = changeType === 'percent'
    ? `price = ROUND(price * ${1 + changeValue / 100}, 2)`
    : `price = ROUND(price + ${changeValue}, 2)`;

  const info = db.prepare(
    `UPDATE products SET ${setPriceExpr}, updated_at = datetime('now') ${where}`
  ).run(...params);

  return info.changes;
}

// ── Categories & suppliers ───────────────────────────────────────────────────
export function listCategories() {
  return getDb().prepare('SELECT * FROM categories ORDER BY sort_order, name').all();
}

export function listSuppliers(activeOnly = true) {
  const sql = activeOnly
    ? 'SELECT * FROM suppliers WHERE active = 1 ORDER BY name'
    : 'SELECT * FROM suppliers ORDER BY name';
  return getDb().prepare(sql).all();
}

export function createSupplier(data: Omit<typeof Object.prototype, never> & { name: string; contact?: string; email?: string; phone?: string; address?: string; notes?: string }) {
  const db = getDb();
  const r = db.prepare(
    'INSERT INTO suppliers (name, contact, email, phone, address, notes) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(data.name, data.contact ?? null, data.email ?? null, data.phone ?? null, data.address ?? null, data.notes ?? null);
  return db.prepare('SELECT * FROM suppliers WHERE supplier_id = ?').get(r.lastInsertRowid);
}

export function createCategory(data: { name: string; parent_id?: number; colour?: string; sort_order?: number }) {
  const db = getDb();
  const r = db.prepare(
    'INSERT INTO categories (name, parent_id, colour, sort_order) VALUES (?, ?, ?, ?)'
  ).run(data.name, data.parent_id ?? null, data.colour ?? null, data.sort_order ?? 0);
  return db.prepare('SELECT * FROM categories WHERE category_id = ?').get(r.lastInsertRowid);
}
