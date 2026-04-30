import { Router } from 'express';
import { getDb } from '../../db/connection.js';
import { signToken } from '../../middleware/auth.js';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireAdmin, requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';
import type { LoginRequest, Shop } from '../../types/index.js';

const router = Router();

// POST /auth/login — PIN login
router.post('/auth/login', (req, res) => {
  const { pin, till_id } = req.body as LoginRequest;

  if (!pin || !till_id) {
    res.status(400).json({ error: 'pin and till_id are required' });
    return;
  }

  const operator = svc.verifyPin(pin);
  if (!operator) {
    res.status(401).json({ error: 'Invalid PIN' });
    return;
  }

  // Verify the till exists and is active
  const till = getDb()
    .prepare('SELECT * FROM tills WHERE till_id = ? AND active = 1')
    .get(till_id) as { shop_id: number; name: string } | undefined;

  if (!till) {
    res.status(400).json({ error: 'Unknown or inactive till' });
    return;
  }

  const shop = getDb()
    .prepare('SELECT * FROM shops WHERE shop_id = ?')
    .get(till.shop_id) as Shop | undefined;

  const token = signToken({
    operator_id: operator.operator_id,
    employee_id: operator.employee_id,
    name: operator.name,
    role: operator.role,
    home_shop_id: operator.home_shop_id,
    backoffice_access: operator.backoffice_access,
    till_id,
  });

  res.json({ token, operator, shop });
});

// GET /operators — list all operators (managers+)
router.get('/operators', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { active } = req.query;
  const operators = svc.listOperators(active !== 'false');
  res.json(operators);
});

// GET /operators/:id
router.get('/operators/:id', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const op = svc.getOperatorById(Number(req.params.id));
  if (!op) {
    res.status(404).json({ error: 'Operator not found' });
    return;
  }
  res.json(op);
});

// POST /operators — create new operator (admin only)
router.post('/operators', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const { employee_id, name, pin, role, home_shop_id, backoffice_access } = req.body;
  if (!employee_id || !name || !pin || !role || !home_shop_id) {
    res.status(400).json({ error: 'employee_id, name, pin, role and home_shop_id are required' });
    return;
  }
  try {
    const op = svc.createOperator({
      employee_id,
      name,
      pin,
      role,
      home_shop_id,
      backoffice_access: backoffice_access ?? false,
      created_by: req.operator!.operator_id,
    });
    res.status(201).json(op);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create operator';
    res.status(400).json({ error: msg });
  }
});

// PATCH /operators/:id — update operator (admin only)
router.patch('/operators/:id', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const op = svc.updateOperator(Number(req.params.id), req.body);
  if (!op) {
    res.status(404).json({ error: 'Operator not found' });
    return;
  }
  res.json(op);
});

// POST /operators/:id/change-pin — change PIN
router.post('/operators/:id/change-pin', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const { pin } = req.body as { pin: string };
  if (!pin || pin.length < 4) {
    res.status(400).json({ error: 'PIN must be at least 4 digits' });
    return;
  }
  const ok = svc.changePin(Number(req.params.id), pin);
  if (!ok) {
    res.status(404).json({ error: 'Operator not found' });
    return;
  }
  res.json({ success: true });
});

// DELETE /operators/:id — deactivate operator (admin only)
router.delete('/operators/:id', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const ok = svc.deactivateOperator(Number(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Operator not found' });
    return;
  }
  res.json({ success: true });
});

// GET /shops — list shops
router.get('/shops', requireAuth, (_req, res) => {
  const shops = getDb().prepare('SELECT * FROM shops ORDER BY shop_id').all();
  res.json(shops);
});

// GET /tills — list tills (optionally filter by shop)
router.get('/tills', requireAuth, (req, res) => {
  const { shop_id } = req.query;
  const sql = shop_id
    ? 'SELECT * FROM tills WHERE shop_id = ? AND active = 1 ORDER BY till_id'
    : 'SELECT * FROM tills WHERE active = 1 ORDER BY till_id';
  const rows = shop_id
    ? getDb().prepare(sql).all(Number(shop_id))
    : getDb().prepare(sql).all();
  res.json(rows);
});

export default router;
