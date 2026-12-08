import bcrypt from 'bcryptjs';
import { getDb } from '../../db/connection.js';
import type { Operator, SafeOperator, Role } from '../../types/index.js';

interface RawOperator extends Omit<Operator, 'backoffice_access' | 'active'> {
  backoffice_access: number;
  active: number;
}

function normalise(row: RawOperator): Operator {
  return {
    ...row,
    backoffice_access: row.backoffice_access === 1,
    active: row.active === 1,
  };
}

function safe(op: Operator): SafeOperator {
  const { pin_hash: _p, ...rest } = op;
  return rest;
}

export function verifyPin(pin: string): SafeOperator | null {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM operators WHERE active = 1')
    .all() as RawOperator[];

  for (const row of rows) {
    if (bcrypt.compareSync(pin, row.pin_hash)) {
      return safe(normalise(row));
    }
  }
  return null;
}

export function getOperatorById(id: number): SafeOperator | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM operators WHERE operator_id = ?')
    .get(id) as RawOperator | undefined;
  return row ? safe(normalise(row)) : null;
}

export function listOperators(activeOnly = true): SafeOperator[] {
  const db = getDb();
  const sql = activeOnly
    ? 'SELECT * FROM operators WHERE active = 1 ORDER BY name'
    : 'SELECT * FROM operators ORDER BY name';
  const rows = db.prepare(sql).all() as RawOperator[];
  return rows.map((r) => safe(normalise(r)));
}

export interface CreateOperatorInput {
  employee_id: string;
  name: string;
  pin: string;
  role: Role;
  home_shop_id: number;
  backoffice_access: boolean;
  created_by: number;
}

export function createOperator(input: CreateOperatorInput): SafeOperator {
  const db = getDb();
  const pinHash = bcrypt.hashSync(input.pin, 10);
  const result = db
    .prepare(
      `INSERT INTO operators (employee_id, name, pin_hash, role, home_shop_id, backoffice_access, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.employee_id,
      input.name,
      pinHash,
      input.role,
      input.home_shop_id,
      input.backoffice_access ? 1 : 0,
      input.created_by
    );

  const row = db
    .prepare('SELECT * FROM operators WHERE operator_id = ?')
    .get(result.lastInsertRowid) as RawOperator;
  return safe(normalise(row));
}

export interface UpdateOperatorInput {
  name?: string;
  role?: Role;
  home_shop_id?: number;
  backoffice_access?: boolean;
  active?: boolean;
}

export function updateOperator(id: number, input: UpdateOperatorInput): SafeOperator | null {
  const db = getDb();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.name !== undefined) { fields.push('name = ?'); values.push(input.name); }
  if (input.role !== undefined) { fields.push('role = ?'); values.push(input.role); }
  if (input.home_shop_id !== undefined) { fields.push('home_shop_id = ?'); values.push(input.home_shop_id); }
  if (input.backoffice_access !== undefined) { fields.push('backoffice_access = ?'); values.push(input.backoffice_access ? 1 : 0); }
  if (input.active !== undefined) { fields.push('active = ?'); values.push(input.active ? 1 : 0); }

  if (fields.length === 0) return getOperatorById(id);

  values.push(id);
  db.prepare(`UPDATE operators SET ${fields.join(', ')} WHERE operator_id = ?`).run(...values);
  return getOperatorById(id);
}

export function changePin(id: number, newPin: string): boolean {
  const db = getDb();
  const hash = bcrypt.hashSync(newPin, 10);
  const info = db
    .prepare('UPDATE operators SET pin_hash = ? WHERE operator_id = ?')
    .run(hash, id);
  return info.changes > 0;
}

export function deactivateOperator(id: number): boolean {
  const db = getDb();
  const info = db
    .prepare('UPDATE operators SET active = 0 WHERE operator_id = ?')
    .run(id);
  return info.changes > 0;
}
