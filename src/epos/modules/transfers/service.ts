import { getDb } from '../../db/connection.js';
import type { StockTransfer, StockTransferLine, CreateTransferRequest } from '../../types/index.js';

export interface TransferWithLines extends StockTransfer {
  lines: (StockTransferLine & { product_name: string; sku: string; size?: string })[];
  from_shop_name: string;
  to_shop_name: string;
  requested_by_name: string;
}

// ── Create transfer request ───────────────────────────────────────────────────
export function createTransfer(input: CreateTransferRequest, requestedBy: number): TransferWithLines {
  const db = getDb();

  const r = db.prepare(
    `INSERT INTO stock_transfers (from_shop_id, to_shop_id, requested_by, notes)
     VALUES (?, ?, ?, ?)`
  ).run(input.from_shop_id, input.to_shop_id, requestedBy, input.notes ?? null);

  const transferId = Number(r.lastInsertRowid);
  const ins = db.prepare(
    `INSERT INTO stock_transfer_lines (transfer_id, product_id, variant_id, qty)
     VALUES (?, ?, ?, ?)`
  );
  for (const line of input.lines) {
    ins.run(transferId, line.product_id, line.variant_id ?? null, line.qty);
  }

  return getTransferById(transferId)!;
}

// ── Read ──────────────────────────────────────────────────────────────────────
export function getTransferById(id: number): TransferWithLines | null {
  const db = getDb();
  const transfer = db.prepare(
    `SELECT st.*,
            sf.name AS from_shop_name, st2.name AS to_shop_name,
            o.name AS requested_by_name
     FROM stock_transfers st
     JOIN shops sf ON st.from_shop_id = sf.shop_id
     JOIN shops st2 ON st.to_shop_id = st2.shop_id
     JOIN operators o ON st.requested_by = o.operator_id
     WHERE st.transfer_id = ?`
  ).get(id) as (StockTransfer & { from_shop_name: string; to_shop_name: string; requested_by_name: string }) | undefined;

  if (!transfer) return null;

  const lines = db.prepare(
    `SELECT stl.*, p.name AS product_name, p.sku, pv.size
     FROM stock_transfer_lines stl
     JOIN products p ON stl.product_id = p.product_id
     LEFT JOIN product_variants pv ON stl.variant_id = pv.variant_id
     WHERE stl.transfer_id = ?`
  ).all(id) as (StockTransferLine & { product_name: string; sku: string; size?: string })[];

  return { ...transfer, lines };
}

export interface TransferQuery {
  from_shop_id?: number;
  to_shop_id?: number;
  status?: string;
  limit?: number;
  offset?: number;
}

export function listTransfers(q: TransferQuery = {}): TransferWithLines[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q.from_shop_id) { conditions.push('st.from_shop_id = ?'); params.push(q.from_shop_id); }
  if (q.to_shop_id) { conditions.push('st.to_shop_id = ?'); params.push(q.to_shop_id); }
  if (q.status) { conditions.push('st.status = ?'); params.push(q.status); }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = q.limit ?? 50;
  const offset = q.offset ?? 0;

  const transfers = db.prepare(
    `SELECT st.*,
            sf.name AS from_shop_name, st2.name AS to_shop_name,
            o.name AS requested_by_name
     FROM stock_transfers st
     JOIN shops sf ON st.from_shop_id = sf.shop_id
     JOIN shops st2 ON st.to_shop_id = st2.shop_id
     JOIN operators o ON st.requested_by = o.operator_id
     ${where}
     ORDER BY st.date_requested DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as (StockTransfer & { from_shop_name: string; to_shop_name: string; requested_by_name: string })[];

  return transfers.map((t) => {
    const lines = db.prepare(
      `SELECT stl.*, p.name AS product_name, p.sku, pv.size
       FROM stock_transfer_lines stl
       JOIN products p ON stl.product_id = p.product_id
       LEFT JOIN product_variants pv ON stl.variant_id = pv.variant_id
       WHERE stl.transfer_id = ?`
    ).all(t.transfer_id) as (StockTransferLine & { product_name: string; sku: string; size?: string })[];
    return { ...t, lines };
  });
}

// ── Dispatch (Shop A marks sent, deducts stock) ───────────────────────────────
export function dispatchTransfer(transferId: number, operatorId: number): TransferWithLines | null {
  const db = getDb();
  const transfer = db.prepare('SELECT * FROM stock_transfers WHERE transfer_id = ?').get(transferId) as StockTransfer | undefined;
  if (!transfer || transfer.status !== 'pending') return null;

  const fromShop = db.prepare('SELECT code FROM shops WHERE shop_id = ?').get(transfer.from_shop_id) as { code: 'CLW' | 'POOLE' } | undefined;
  const fromCol = fromShop?.code === 'POOLE' ? 'stock_poole' : 'stock_clw';

  const lines = db
    .prepare('SELECT * FROM stock_transfer_lines WHERE transfer_id = ?')
    .all(transferId) as StockTransferLine[];

  for (const line of lines) {
    if (line.variant_id) {
      db.prepare(`UPDATE product_variants SET ${fromCol} = MAX(0, ${fromCol} - ?) WHERE variant_id = ?`)
        .run(line.qty, line.variant_id);
    } else {
      db.prepare(
        `UPDATE product_variants SET ${fromCol} = MAX(0, ${fromCol} - ?)
         WHERE variant_id = (SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1)`
      ).run(line.qty, line.product_id);
    }
  }

  db.prepare(
    "UPDATE stock_transfers SET status = 'in_transit', dispatched_by = ?, date_dispatched = datetime('now') WHERE transfer_id = ?"
  ).run(operatorId, transferId);

  return getTransferById(transferId);
}

// ── Receive (Shop B confirms receipt, adds stock) ─────────────────────────────
export function receiveTransfer(transferId: number, operatorId: number): TransferWithLines | null {
  const db = getDb();
  const transfer = db.prepare('SELECT * FROM stock_transfers WHERE transfer_id = ?').get(transferId) as StockTransfer | undefined;
  if (!transfer || transfer.status !== 'in_transit') return null;

  const toShop = db.prepare('SELECT code FROM shops WHERE shop_id = ?').get(transfer.to_shop_id) as { code: 'CLW' | 'POOLE' } | undefined;
  const toCol = toShop?.code === 'POOLE' ? 'stock_poole' : 'stock_clw';

  const lines = db
    .prepare('SELECT * FROM stock_transfer_lines WHERE transfer_id = ?')
    .all(transferId) as StockTransferLine[];

  for (const line of lines) {
    if (line.variant_id) {
      db.prepare(`UPDATE product_variants SET ${toCol} = ${toCol} + ? WHERE variant_id = ?`)
        .run(line.qty, line.variant_id);
    } else {
      db.prepare(
        `UPDATE product_variants SET ${toCol} = ${toCol} + ?
         WHERE variant_id = (SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1)`
      ).run(line.qty, line.product_id);
    }
  }

  db.prepare(
    "UPDATE stock_transfers SET status = 'received', received_by = ?, date_received = datetime('now') WHERE transfer_id = ?"
  ).run(operatorId, transferId);

  return getTransferById(transferId);
}

export function cancelTransfer(transferId: number): TransferWithLines | null {
  const db = getDb();
  const info = db.prepare(
    "UPDATE stock_transfers SET status = 'cancelled' WHERE transfer_id = ? AND status = 'pending'"
  ).run(transferId);
  return info.changes > 0 ? getTransferById(transferId) : null;
}
