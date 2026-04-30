import { getDb } from '../../db/connection.js';
import type {
  Transaction,
  TransactionLine,
  HeldSale,
  Layaway,
  Payout,
  CreateTransactionRequest,
  BasketItem,
} from '../../types/index.js';

// ── Helpers ───────────────────────────────────────────────────────────────────
function roundTo2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcVat(total: number, vatRate: number): number {
  // VAT inclusive: vat = total - (total / (1 + vatRate/100))
  return roundTo2(total - total / (1 + vatRate / 100));
}

// ── Create sale ───────────────────────────────────────────────────────────────
export interface SaleResult {
  transaction: Transaction;
  lines: TransactionLine[];
  change: number;
}

export function createSale(req: CreateTransactionRequest, operatorId: number): SaleResult {
  const db = getDb();

  let subtotal = 0;
  const lineData: {
    product_id: number;
    variant_id: number | null;
    qty: number;
    unit_price: number;
    line_total: number;
    discount: number;
    hire_flag: boolean;
    vat_rate: number;
  }[] = [];

  for (const item of req.items) {
    const lineTotal = roundTo2(item.unit_price * item.qty - (item.discount ?? 0));
    const product = db
      .prepare('SELECT vat_rate, hire_flag FROM products WHERE product_id = ?')
      .get(item.product_id) as { vat_rate: number; hire_flag: number } | undefined;

    lineData.push({
      product_id: item.product_id,
      variant_id: item.variant_id,
      qty: item.qty,
      unit_price: item.unit_price,
      line_total: lineTotal,
      discount: item.discount ?? 0,
      hire_flag: item.hire_flag || product?.hire_flag === 1,
      vat_rate: product?.vat_rate ?? 20,
    });
    subtotal += lineTotal;
  }

  subtotal = roundTo2(subtotal);
  const discountAmount = roundTo2(req.discount_amount ?? 0);
  const total = roundTo2(Math.max(0, subtotal - discountAmount));
  const vat = roundTo2(lineData.reduce((acc, l) => acc + calcVat(l.line_total, l.vat_rate), 0));
  const changeDue = req.payment_method === 'cash' && req.cash_tendered != null
    ? roundTo2(req.cash_tendered - total)
    : 0;

  const tx = db.prepare(
    `INSERT INTO transactions
       (till_id, shop_id, operator_id, customer_id, subtotal, discount_amount, total, vat,
        payment_method, cash_tendered, change_given, status, magento_order_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'complete', ?, ?)`
  ).run(
    req.till_id,
    req.shop_id,
    operatorId,
    req.customer_id ?? '100',
    subtotal,
    discountAmount,
    total,
    vat,
    req.payment_method,
    req.cash_tendered ?? null,
    changeDue > 0 ? changeDue : null,
    req.magento_order_id ?? null,
    req.notes ?? null,
  );

  const transactionId = Number(tx.lastInsertRowid);
  const shopRow = db
    .prepare('SELECT code FROM shops WHERE shop_id = ?')
    .get(req.shop_id) as { code: 'CLW' | 'POOLE' } | undefined;
  const shopCol = shopRow?.code === 'POOLE' ? 'stock_poole' : 'stock_clw';

  const insLine = db.prepare(
    `INSERT INTO transaction_lines (transaction_id, product_id, variant_id, qty, unit_price, line_total, discount, hire_flag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const l of lineData) {
    insLine.run(transactionId, l.product_id, l.variant_id, l.qty, l.unit_price, l.line_total, l.discount, l.hire_flag ? 1 : 0);

    // Deduct stock from the correct variant
    if (l.variant_id) {
      db.prepare(`UPDATE product_variants SET ${shopCol} = MAX(0, ${shopCol} - ?) WHERE variant_id = ?`)
        .run(l.qty, l.variant_id);
    } else {
      // No variant specified — deduct from first variant of this product
      db.prepare(
        `UPDATE product_variants SET ${shopCol} = MAX(0, ${shopCol} - ?)
         WHERE variant_id = (SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1)`
      ).run(l.qty, l.product_id);
    }
    db.prepare("UPDATE products SET updated_at = datetime('now') WHERE product_id = ?").run(l.product_id);
  }

  const transaction = db
    .prepare('SELECT * FROM transactions WHERE transaction_id = ?')
    .get(transactionId) as Transaction;
  const lines = db
    .prepare('SELECT * FROM transaction_lines WHERE transaction_id = ?')
    .all(transactionId) as TransactionLine[];

  return { transaction, lines, change: changeDue };
}

// ── Refund ─────────────────────────────────────────────────────────────────────
export function createRefund(
  originalId: number,
  operatorId: number,
  tillId: string,
  itemFilter?: { line_id: number; qty: number }[]
): SaleResult {
  const db = getDb();
  const original = db
    .prepare('SELECT * FROM transactions WHERE transaction_id = ?')
    .get(originalId) as Transaction | undefined;
  if (!original) throw new Error('Original transaction not found');
  if (original.status === 'refunded') throw new Error('Transaction already refunded');

  const originalLines = db
    .prepare('SELECT * FROM transaction_lines WHERE transaction_id = ?')
    .all(originalId) as TransactionLine[];

  const linesToRefund = itemFilter
    ? originalLines
        .filter((l) => itemFilter.some((f) => f.line_id === l.line_id))
        .map((l) => {
          const filter = itemFilter.find((f) => f.line_id === l.line_id)!;
          return { ...l, qty: filter.qty, line_total: roundTo2(l.unit_price * filter.qty) };
        })
    : originalLines;

  const refundSubtotal = roundTo2(linesToRefund.reduce((s, l) => s + l.line_total, 0));
  const refundTotal = roundTo2(refundSubtotal);

  const tx = db.prepare(
    `INSERT INTO transactions
       (till_id, shop_id, operator_id, customer_id, subtotal, discount_amount, total, vat,
        payment_method, status, refund_of, notes)
     VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, 'refunded', ?, 'Refund')`
  ).run(tillId, original.shop_id, operatorId, original.customer_id, refundSubtotal, refundTotal, original.payment_method, originalId);

  const refundId = Number(tx.lastInsertRowid);
  const shopRow = db
    .prepare('SELECT code FROM shops WHERE shop_id = ?')
    .get(original.shop_id) as { code: 'CLW' | 'POOLE' } | undefined;
  const shopCol = shopRow?.code === 'POOLE' ? 'stock_poole' : 'stock_clw';

  const insLine = db.prepare(
    `INSERT INTO transaction_lines (transaction_id, product_id, variant_id, qty, unit_price, line_total, discount, hire_flag)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  );

  for (const l of linesToRefund) {
    insLine.run(refundId, l.product_id, l.variant_id, l.qty, l.unit_price, l.line_total, l.hire_flag ? 1 : 0);
    if (l.variant_id) {
      db.prepare(`UPDATE product_variants SET ${shopCol} = ${shopCol} + ? WHERE variant_id = ?`).run(l.qty, l.variant_id);
    } else {
      db.prepare(
        `UPDATE product_variants SET ${shopCol} = ${shopCol} + ?
         WHERE variant_id = (SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1)`
      ).run(l.qty, l.product_id);
    }
  }

  // Mark original as refunded only if full refund
  if (!itemFilter) {
    db.prepare("UPDATE transactions SET status = 'refunded' WHERE transaction_id = ?").run(originalId);
  }

  const transaction = db.prepare('SELECT * FROM transactions WHERE transaction_id = ?').get(refundId) as Transaction;
  const lines = db.prepare('SELECT * FROM transaction_lines WHERE transaction_id = ?').all(refundId) as TransactionLine[];
  return { transaction, lines, change: 0 };
}

// ── Query transactions ────────────────────────────────────────────────────────
export interface TransactionQuery {
  shop_id?: number;
  operator_id?: number;
  till_id?: string;
  date_from?: string;
  date_to?: string;
  status?: string;
  limit?: number;
  offset?: number;
}

export function listTransactions(q: TransactionQuery) {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q.shop_id) { conditions.push('t.shop_id = ?'); params.push(q.shop_id); }
  if (q.operator_id) { conditions.push('t.operator_id = ?'); params.push(q.operator_id); }
  if (q.till_id) { conditions.push('t.till_id = ?'); params.push(q.till_id); }
  if (q.date_from) { conditions.push('t.datetime >= ?'); params.push(q.date_from); }
  if (q.date_to) { conditions.push('t.datetime <= ?'); params.push(q.date_to); }
  if (q.status) { conditions.push('t.status = ?'); params.push(q.status); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = q.limit ?? 50;
  const offset = q.offset ?? 0;

  return db.prepare(
    `SELECT t.*, o.name AS operator_name, s.name AS shop_name
     FROM transactions t
     JOIN operators o ON t.operator_id = o.operator_id
     JOIN shops s ON t.shop_id = s.shop_id
     ${where}
     ORDER BY t.datetime DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
}

export function getTransactionWithLines(id: number) {
  const db = getDb();
  const transaction = db
    .prepare(
      `SELECT t.*, o.name AS operator_name, s.name AS shop_name
       FROM transactions t
       JOIN operators o ON t.operator_id = o.operator_id
       JOIN shops s ON t.shop_id = s.shop_id
       WHERE t.transaction_id = ?`
    )
    .get(id);
  if (!transaction) return null;

  const lines = db.prepare(
    `SELECT tl.*, p.name AS product_name, p.sku,
            pv.size, pv.colour
     FROM transaction_lines tl
     JOIN products p ON tl.product_id = p.product_id
     LEFT JOIN product_variants pv ON tl.variant_id = pv.variant_id
     WHERE tl.transaction_id = ?`
  ).all(id);

  return { transaction, lines };
}

// ── Hold / Recall sale ─────────────────────────────────────────────────────────
export function holdSale(
  tillId: string,
  operatorId: number,
  shopId: number,
  basket: BasketItem[],
  reference?: string
): HeldSale {
  const db = getDb();
  const r = db.prepare(
    `INSERT INTO held_sales (till_id, operator_id, shop_id, reference, basket_json)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tillId, operatorId, shopId, reference ?? null, JSON.stringify(basket));
  return db.prepare('SELECT * FROM held_sales WHERE held_id = ?').get(r.lastInsertRowid) as HeldSale;
}

export function listHeldSales(tillId: string): HeldSale[] {
  return getDb()
    .prepare('SELECT * FROM held_sales WHERE till_id = ? ORDER BY created_at DESC')
    .all(tillId) as HeldSale[];
}

export function recallHeldSale(heldId: number): HeldSale | null {
  const db = getDb();
  const sale = db.prepare('SELECT * FROM held_sales WHERE held_id = ?').get(heldId) as HeldSale | null;
  if (sale) db.prepare('DELETE FROM held_sales WHERE held_id = ?').run(heldId);
  return sale;
}

// ── Layaway ────────────────────────────────────────────────────────────────────
export function createLayaway(
  customerName: string,
  customerPhone: string | undefined,
  operatorId: number,
  shopId: number,
  total: number,
  depositPaid: number,
  items: BasketItem[]
): Layaway {
  const db = getDb();
  const balance = roundTo2(total - depositPaid);
  const r = db.prepare(
    `INSERT INTO layaways (customer_name, customer_phone, operator_id, shop_id, total, deposit_paid, balance, items_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(customerName, customerPhone ?? null, operatorId, shopId, total, depositPaid, balance, JSON.stringify(items));
  return db.prepare('SELECT * FROM layaways WHERE layaway_id = ?').get(r.lastInsertRowid) as Layaway;
}

export function listLayaways(shopId?: number, status?: string): Layaway[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (shopId) { conditions.push('shop_id = ?'); params.push(shopId); }
  if (status) { conditions.push('status = ?'); params.push(status); }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM layaways ${where} ORDER BY created_at DESC`).all(...params) as Layaway[];
}

export function completeLayaway(layawayId: number, amountPaid: number): Layaway | null {
  const db = getDb();
  const layaway = db.prepare('SELECT * FROM layaways WHERE layaway_id = ?').get(layawayId) as Layaway | undefined;
  if (!layaway) return null;
  const newBalance = roundTo2(layaway.balance - amountPaid);
  const newDeposit = roundTo2(layaway.deposit_paid + amountPaid);
  const status = newBalance <= 0 ? 'collected' : 'active';
  db.prepare(
    `UPDATE layaways SET deposit_paid = ?, balance = ?, status = ?,
     completed_at = CASE WHEN ? = 'collected' THEN datetime('now') ELSE completed_at END
     WHERE layaway_id = ?`
  ).run(newDeposit, Math.max(0, newBalance), status, status, layawayId);
  return db.prepare('SELECT * FROM layaways WHERE layaway_id = ?').get(layawayId) as Layaway;
}

// ── Payout ────────────────────────────────────────────────────────────────────
export function createPayout(tillId: string, shopId: number, operatorId: number, amount: number, reason?: string): Payout {
  const db = getDb();
  const r = db.prepare(
    'INSERT INTO payouts (till_id, shop_id, operator_id, amount, reason) VALUES (?, ?, ?, ?, ?)'
  ).run(tillId, shopId, operatorId, amount, reason ?? null);
  return db.prepare('SELECT * FROM payouts WHERE payout_id = ?').get(r.lastInsertRowid) as Payout;
}

// ── Float declaration ─────────────────────────────────────────────────────────
export function declareFloat(tillId: string, shopId: number, operatorId: number, amount: number, type: 'open' | 'close') {
  const db = getDb();
  const r = db.prepare(
    'INSERT INTO float_declarations (till_id, shop_id, operator_id, amount, type) VALUES (?, ?, ?, ?, ?)'
  ).run(tillId, shopId, operatorId, amount, type);
  return db.prepare('SELECT * FROM float_declarations WHERE id = ?').get(r.lastInsertRowid);
}

// ── Offline queue replay ──────────────────────────────────────────────────────
export interface QueuedTransaction extends CreateTransactionRequest {
  offline_id: string;
}

export function replayOfflineQueue(queue: QueuedTransaction[], operatorId: number): { offline_id: string; transaction_id: number; error?: string }[] {
  return queue.map((item) => {
    try {
      const result = createSale(item, operatorId);
      return { offline_id: item.offline_id, transaction_id: result.transaction.transaction_id };
    } catch (err) {
      return { offline_id: item.offline_id, transaction_id: -1, error: err instanceof Error ? err.message : 'Unknown error' };
    }
  });
}
