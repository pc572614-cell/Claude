import { getDb } from '../../db/connection.js';
import type {
  ZReadReport,
  SalesByPeriodRow,
  SalesByCategoryRow,
  SalesByProductRow,
  SalesByOperatorRow,
  StockValuationRow,
  LowStockRow,
  SupplierSpendRow,
} from '../../types/index.js';

// ── Z-Read / End of Day ───────────────────────────────────────────────────────
export function generateZRead(shopId: number, date: string): ZReadReport {
  const db = getDb();
  const shop = db.prepare('SELECT * FROM shops WHERE shop_id = ?').get(shopId) as { name: string } | undefined;

  const dateStart = `${date} 00:00:00`;
  const dateEnd = `${date} 23:59:59`;

  const salesSummary = db.prepare(
    `SELECT
       COUNT(*) AS transaction_count,
       COALESCE(SUM(total), 0) AS gross_sales,
       COALESCE(SUM(vat), 0) AS vat_collected,
       COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total ELSE 0 END), 0) AS cash_total,
       COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total ELSE 0 END), 0) AS card_total,
       COALESCE(SUM(CASE WHEN payment_method = 'contactless' THEN total ELSE 0 END), 0) AS contactless_total,
       COALESCE(SUM(discount_amount), 0) AS discounts_total,
       COALESCE(SUM(CASE WHEN status = 'complete' THEN 1 ELSE 0 END), 0) AS completed_count
     FROM transactions
     WHERE shop_id = ? AND datetime BETWEEN ? AND ? AND status != 'voided'`
  ).get(shopId, dateStart, dateEnd) as {
    transaction_count: number;
    gross_sales: number;
    vat_collected: number;
    cash_total: number;
    card_total: number;
    contactless_total: number;
    discounts_total: number;
    completed_count: number;
  };

  const refundsSummary = db.prepare(
    `SELECT COALESCE(SUM(total), 0) AS refunds_total
     FROM transactions
     WHERE shop_id = ? AND datetime BETWEEN ? AND ? AND status = 'refunded'`
  ).get(shopId, dateStart, dateEnd) as { refunds_total: number };

  const itemsSold = db.prepare(
    `SELECT COALESCE(SUM(tl.qty), 0) AS items_sold
     FROM transaction_lines tl
     JOIN transactions t ON tl.transaction_id = t.transaction_id
     WHERE t.shop_id = ? AND t.datetime BETWEEN ? AND ? AND t.status = 'complete'`
  ).get(shopId, dateStart, dateEnd) as { items_sold: number };

  const payouts = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) AS payouts_total
     FROM payouts
     WHERE shop_id = ? AND datetime BETWEEN ? AND ?`
  ).get(shopId, dateStart, dateEnd) as { payouts_total: number };

  const openFloat = db.prepare(
    `SELECT COALESCE(amount, 0) AS amount
     FROM float_declarations
     WHERE shop_id = ? AND type = 'open' AND datetime BETWEEN ? AND ?
     ORDER BY datetime DESC LIMIT 1`
  ).get(shopId, dateStart, dateEnd) as { amount: number } | undefined;

  const gross = salesSummary.gross_sales;
  const refunds = refundsSummary.refunds_total;
  const netSales = Math.round((gross - refunds) * 100) / 100;
  const netExVat = Math.round((netSales - salesSummary.vat_collected) * 100) / 100;
  const openingFloat = openFloat?.amount ?? 100;
  const expectedCash = openingFloat + salesSummary.cash_total - payouts.payouts_total;

  const txCount = salesSummary.transaction_count;
  const avg = txCount > 0 ? Math.round((gross / txCount) * 100) / 100 : 0;

  return {
    shop_id: shopId,
    shop_name: shop?.name ?? `Shop ${shopId}`,
    date,
    opening_float: openingFloat,
    gross_sales: gross,
    transaction_count: txCount,
    avg_transaction_value: avg,
    items_sold: itemsSold.items_sold,
    cash_total: salesSummary.cash_total,
    card_total: salesSummary.card_total,
    contactless_total: salesSummary.contactless_total,
    refunds_total: refunds,
    vat_collected: salesSummary.vat_collected,
    net_sales: netExVat,
    discounts_total: salesSummary.discounts_total,
    payouts_total: payouts.payouts_total,
    expected_cash_in_drawer: Math.round(expectedCash * 100) / 100,
  };
}

// ── Sales by period (day / week / month) ─────────────────────────────────────
export type PeriodGranularity = 'day' | 'week' | 'month';

export function salesByPeriod(
  shopId: number | null,
  dateFrom: string,
  dateTo: string,
  granularity: PeriodGranularity = 'day'
): SalesByPeriodRow[] {
  const db = getDb();
  const periodFormat = granularity === 'month' ? '%Y-%m' : granularity === 'week' ? '%Y-W%W' : '%Y-%m-%d';
  const shopFilter = shopId ? 'AND shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT
       strftime('${periodFormat}', datetime) AS period,
       COUNT(*) AS transaction_count,
       ROUND(SUM(CASE WHEN status = 'complete' THEN total ELSE 0 END), 2) AS gross_sales,
       ROUND(SUM(CASE WHEN status = 'complete' THEN total - vat ELSE 0 END), 2) AS net_sales,
       ROUND(SUM(CASE WHEN status = 'complete' THEN vat ELSE 0 END), 2) AS vat,
       ROUND(SUM(CASE WHEN status = 'refunded' THEN total ELSE 0 END), 2) AS refunds
     FROM transactions
     WHERE datetime BETWEEN ? AND ? ${shopFilter} AND status != 'voided'
     GROUP BY period
     ORDER BY period ASC`
  ).all(...params) as SalesByPeriodRow[];
}

// ── Sales by category ─────────────────────────────────────────────────────────
export function salesByCategory(
  shopId: number | null,
  dateFrom: string,
  dateTo: string
): SalesByCategoryRow[] {
  const db = getDb();
  const shopFilter = shopId ? 'AND t.shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT
       COALESCE(c.name, 'Uncategorised') AS category_name,
       SUM(tl.qty) AS qty_sold,
       ROUND(SUM(tl.line_total), 2) AS gross_sales
     FROM transaction_lines tl
     JOIN transactions t ON tl.transaction_id = t.transaction_id
     JOIN products p ON tl.product_id = p.product_id
     LEFT JOIN categories c ON p.category_id = c.category_id
     WHERE t.datetime BETWEEN ? AND ? ${shopFilter} AND t.status = 'complete'
     GROUP BY c.category_id
     ORDER BY gross_sales DESC`
  ).all(...params) as SalesByCategoryRow[];
}

// ── Sales by product (best sellers) ──────────────────────────────────────────
export function salesByProduct(
  shopId: number | null,
  dateFrom: string,
  dateTo: string,
  limit = 50
): SalesByProductRow[] {
  const db = getDb();
  const shopFilter = shopId ? 'AND t.shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);
  params.push(limit);

  return db.prepare(
    `SELECT
       p.product_id, p.sku, p.name,
       SUM(tl.qty) AS qty_sold,
       ROUND(SUM(tl.line_total), 2) AS gross_sales
     FROM transaction_lines tl
     JOIN transactions t ON tl.transaction_id = t.transaction_id
     JOIN products p ON tl.product_id = p.product_id
     WHERE t.datetime BETWEEN ? AND ? ${shopFilter} AND t.status = 'complete'
     GROUP BY p.product_id
     ORDER BY qty_sold DESC
     LIMIT ?`
  ).all(...params) as SalesByProductRow[];
}

// ── Sales by operator ─────────────────────────────────────────────────────────
export function salesByOperator(
  shopId: number | null,
  dateFrom: string,
  dateTo: string
): SalesByOperatorRow[] {
  const db = getDb();
  const shopFilter = shopId ? 'AND t.shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT
       o.operator_id, o.name,
       COUNT(DISTINCT t.transaction_id) AS transaction_count,
       ROUND(SUM(CASE WHEN t.status = 'complete' THEN t.total ELSE 0 END), 2) AS gross_sales
     FROM transactions t
     JOIN operators o ON t.operator_id = o.operator_id
     WHERE t.datetime BETWEEN ? AND ? ${shopFilter} AND t.status != 'voided'
     GROUP BY o.operator_id
     ORDER BY gross_sales DESC`
  ).all(...params) as SalesByOperatorRow[];
}

// ── Sales by payment method ───────────────────────────────────────────────────
export function salesByPaymentMethod(shopId: number | null, dateFrom: string, dateTo: string) {
  const db = getDb();
  const shopFilter = shopId ? 'AND shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT payment_method,
       COUNT(*) AS transaction_count,
       ROUND(SUM(total), 2) AS total_amount
     FROM transactions
     WHERE datetime BETWEEN ? AND ? ${shopFilter} AND status = 'complete'
     GROUP BY payment_method`
  ).all(...params);
}

// ── Stock valuation ───────────────────────────────────────────────────────────
export function stockValuation(): StockValuationRow[] {
  const db = getDb();
  return db.prepare(
    `SELECT
       p.product_id, p.sku, p.name,
       COALESCE(SUM(pv.stock_clw), 0) AS stock_clw,
       COALESCE(SUM(pv.stock_poole), 0) AS stock_poole,
       COALESCE(SUM(pv.stock_clw + pv.stock_poole), 0) AS total_stock,
       p.cost_price,
       p.price,
       ROUND(COALESCE(p.cost_price, 0) * COALESCE(SUM(pv.stock_clw + pv.stock_poole), 0), 2) AS cost_value,
       ROUND(p.price * COALESCE(SUM(pv.stock_clw + pv.stock_poole), 0), 2) AS retail_value
     FROM products p
     LEFT JOIN product_variants pv ON p.product_id = pv.product_id
     WHERE p.active = 1
     GROUP BY p.product_id
     ORDER BY retail_value DESC`
  ).all() as StockValuationRow[];
}

// ── Low stock report ──────────────────────────────────────────────────────────
export function lowStockReport(threshold?: number): LowStockRow[] {
  const db = getDb();
  const defaultThreshold = threshold ??
    parseInt((db.prepare("SELECT value FROM settings WHERE key = 'low_stock_alert_threshold'").get() as { value: string } | undefined)?.value ?? '5', 10);

  return db.prepare(
    `SELECT
       p.product_id, p.sku, p.name,
       'CLW' AS shop,
       SUM(pv.stock_clw) AS stock,
       MIN(pv.reorder_point) AS reorder_point
     FROM products p
     JOIN product_variants pv ON p.product_id = pv.product_id
     WHERE p.active = 1
     GROUP BY p.product_id
     HAVING stock <= ? AND stock > 0

     UNION ALL

     SELECT
       p.product_id, p.sku, p.name,
       'POOLE' AS shop,
       SUM(pv.stock_poole) AS stock,
       MIN(pv.reorder_point) AS reorder_point
     FROM products p
     JOIN product_variants pv ON p.product_id = pv.product_id
     WHERE p.active = 1
     GROUP BY p.product_id
     HAVING stock <= ? AND stock > 0

     ORDER BY stock ASC`
  ).all(defaultThreshold, defaultThreshold) as LowStockRow[];
}

// ── Zero stock report ─────────────────────────────────────────────────────────
export function zeroStockReport(): { product_id: number; sku: string; name: string; category_name?: string }[] {
  const db = getDb();
  return db.prepare(
    `SELECT p.product_id, p.sku, p.name, c.name AS category_name
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.category_id
     LEFT JOIN product_variants pv ON p.product_id = pv.product_id
     WHERE p.active = 1
     GROUP BY p.product_id
     HAVING COALESCE(SUM(pv.stock_clw + pv.stock_poole), 0) = 0
     ORDER BY p.name`
  ).all() as { product_id: number; sku: string; name: string; category_name?: string }[];
}

// ── Supplier spend ────────────────────────────────────────────────────────────
export function supplierSpend(dateFrom: string, dateTo: string): SupplierSpendRow[] {
  const db = getDb();
  return db.prepare(
    `SELECT
       COALESCE(d.supplier_id, -1) AS supplier_id,
       d.supplier_name,
       COUNT(*) AS delivery_count,
       ROUND(SUM(d.total_cost), 2) AS total_spend
     FROM deliveries d
     WHERE d.datetime BETWEEN ? AND ? AND d.status = 'complete'
     GROUP BY d.supplier_name
     ORDER BY total_spend DESC`
  ).all(`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`) as SupplierSpendRow[];
}

// ── Refunds report ────────────────────────────────────────────────────────────
export function refundsReport(shopId: number | null, dateFrom: string, dateTo: string) {
  const db = getDb();
  const shopFilter = shopId ? 'AND t.shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT t.transaction_id, t.datetime, t.total, t.payment_method,
            o.name AS operator_name, t.notes, t.refund_of,
            s.name AS shop_name
     FROM transactions t
     JOIN operators o ON t.operator_id = o.operator_id
     JOIN shops s ON t.shop_id = s.shop_id
     WHERE t.datetime BETWEEN ? AND ? ${shopFilter} AND t.status = 'refunded'
     ORDER BY t.datetime DESC`
  ).all(...params);
}

// ── Discounts report ──────────────────────────────────────────────────────────
export function discountsReport(shopId: number | null, dateFrom: string, dateTo: string) {
  const db = getDb();
  const shopFilter = shopId ? 'AND t.shop_id = ?' : '';
  const params: unknown[] = [`${dateFrom} 00:00:00`, `${dateTo} 23:59:59`];
  if (shopId) params.push(shopId);

  return db.prepare(
    `SELECT t.transaction_id, t.datetime, t.discount_amount,
            o.name AS operator_name, s.name AS shop_name, t.total
     FROM transactions t
     JOIN operators o ON t.operator_id = o.operator_id
     JOIN shops s ON t.shop_id = s.shop_id
     WHERE t.datetime BETWEEN ? AND ? ${shopFilter} AND t.discount_amount > 0 AND t.status = 'complete'
     ORDER BY t.discount_amount DESC`
  ).all(...params);
}

// ── Back office dashboard ─────────────────────────────────────────────────────
export function dashboardSummary(shopId: number | null) {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const shopFilter = shopId ? 'AND shop_id = ?' : '';
  const params = (shopId ? [shopId] : []) as unknown[];

  const todaySales = db.prepare(
    `SELECT
       ROUND(COALESCE(SUM(total), 0), 2) AS revenue,
       COUNT(*) AS transaction_count
     FROM transactions
     WHERE DATE(datetime) = '${today}' ${shopFilter} AND status = 'complete'`
  ).get(...params) as { revenue: number; transaction_count: number };

  const lowStockCount = (db.prepare(
    `SELECT COUNT(*) AS n FROM (
       SELECT p.product_id FROM products p
       JOIN product_variants pv ON p.product_id = pv.product_id
       WHERE p.active = 1
       GROUP BY p.product_id
       HAVING SUM(pv.stock_clw + pv.stock_poole) <= 5
     )`
  ).get() as { n: number }).n;

  const pendingOnlineOrders = (db.prepare(
    "SELECT COUNT(*) AS n FROM magento_orders WHERE status = 'pending'"
  ).get() as { n: number }).n;

  const hireOverdue = (db.prepare("SELECT COUNT(*) AS n FROM hire_records WHERE status = 'overdue'").get() as { n: number }).n;

  return {
    today_revenue: todaySales.revenue,
    today_transactions: todaySales.transaction_count,
    low_stock_count: lowStockCount,
    pending_online_orders: pendingOnlineOrders,
    hire_overdue: hireOverdue,
    date: today,
  };
}
