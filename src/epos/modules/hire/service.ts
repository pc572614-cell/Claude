import { getDb } from '../../db/connection.js';
import type { HireRecord, HireStatus, CreateHireRequest } from '../../types/index.js';

type RawHire = Omit<HireRecord, 'deposit_returned'> & { deposit_returned: number };

function norm(r: RawHire): HireRecord {
  return { ...r, deposit_returned: r.deposit_returned === 1 };
}

// ── Create hire record ────────────────────────────────────────────────────────
export function createHire(input: CreateHireRequest, operatorId: number): HireRecord {
  const db = getDb();
  const r = db.prepare(
    `INSERT INTO hire_records
       (customer_name, customer_phone, customer_email, product_id, variant_id,
        hire_date, return_date, hire_fee, deposit_amount, operator_id, transaction_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.customer_name,
    input.customer_phone ?? null,
    input.customer_email ?? null,
    input.product_id,
    input.variant_id ?? null,
    input.hire_date,
    input.return_date,
    input.hire_fee,
    input.deposit_amount,
    operatorId,
    input.transaction_id ?? null,
    input.notes ?? null,
  );
  return norm(db.prepare('SELECT * FROM hire_records WHERE hire_id = ?').get(r.lastInsertRowid) as RawHire);
}

// ── Read ──────────────────────────────────────────────────────────────────────
export function getHireById(id: number): HireRecord | null {
  const db = getDb();
  const row = db.prepare(
    `SELECT h.*, p.name AS product_name, p.sku, pv.size,
            o.name AS operator_name
     FROM hire_records h
     JOIN products p ON h.product_id = p.product_id
     LEFT JOIN product_variants pv ON h.variant_id = pv.variant_id
     JOIN operators o ON h.operator_id = o.operator_id
     WHERE h.hire_id = ?`
  ).get(id) as (RawHire & { product_name: string; sku: string; size?: string; operator_name: string }) | undefined;
  return row ? norm(row) : null;
}

export interface HireQuery {
  status?: HireStatus;
  overdue_only?: boolean;
  limit?: number;
  offset?: number;
}

export function listHires(q: HireQuery = {}): HireRecord[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q.status) { conditions.push('h.status = ?'); params.push(q.status); }
  if (q.overdue_only) {
    conditions.push("h.return_date < date('now') AND h.status = 'active'");
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = q.limit ?? 100;
  const offset = q.offset ?? 0;

  const rows = db.prepare(
    `SELECT h.*, p.name AS product_name, p.sku, pv.size, o.name AS operator_name
     FROM hire_records h
     JOIN products p ON h.product_id = p.product_id
     LEFT JOIN product_variants pv ON h.variant_id = pv.variant_id
     JOIN operators o ON h.operator_id = o.operator_id
     ${where}
     ORDER BY h.return_date ASC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as RawHire[];

  return rows.map(norm);
}

// ── Mark returned ────────────────────────────────────────────────────────────
export function markReturned(hireId: number, depositReturned: boolean): HireRecord | null {
  const db = getDb();
  const hire = db.prepare('SELECT * FROM hire_records WHERE hire_id = ?').get(hireId) as RawHire | undefined;
  if (!hire) return null;

  db.prepare(
    `UPDATE hire_records SET
       status = 'returned',
       actual_return_date = date('now'),
       deposit_returned = ?,
       deposit_returned_date = CASE WHEN ? = 1 THEN date('now') ELSE NULL END
     WHERE hire_id = ?`
  ).run(depositReturned ? 1 : 0, depositReturned ? 1 : 0, hireId);

  return getHireById(hireId);
}

export function forfeitDeposit(hireId: number): HireRecord | null {
  const db = getDb();
  db.prepare("UPDATE hire_records SET status = 'forfeited' WHERE hire_id = ?").run(hireId);
  return getHireById(hireId);
}

// ── Auto mark overdue ─────────────────────────────────────────────────────────
export function markOverdueHires(): number {
  const db = getDb();
  const info = db.prepare(
    "UPDATE hire_records SET status = 'overdue' WHERE return_date < date('now') AND status = 'active'"
  ).run();
  return info.changes;
}

// ── Dashboard summary ─────────────────────────────────────────────────────────
export function hireSummary(): {
  active: number;
  due_today: number;
  overdue: number;
  deposit_held: number;
} {
  const db = getDb();
  const active = (db.prepare("SELECT COUNT(*) AS n FROM hire_records WHERE status = 'active'").get() as { n: number }).n;
  const due_today = (db.prepare("SELECT COUNT(*) AS n FROM hire_records WHERE return_date = date('now') AND status = 'active'").get() as { n: number }).n;
  const overdue = (db.prepare("SELECT COUNT(*) AS n FROM hire_records WHERE status = 'overdue'").get() as { n: number }).n;
  const deposit_held = (db.prepare(
    "SELECT COALESCE(SUM(deposit_amount), 0) AS total FROM hire_records WHERE status IN ('active', 'overdue') AND deposit_returned = 0"
  ).get() as { total: number }).total;

  return { active, due_today, overdue, deposit_held };
}
