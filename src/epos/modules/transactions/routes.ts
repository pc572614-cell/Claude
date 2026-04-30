import { Router } from 'express';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';
import type { CreateTransactionRequest, RefundRequest } from '../../types/index.js';

const router = Router();

// ── Sales ─────────────────────────────────────────────────────────────────────
router.post('/transactions', requireAuth, (req, res) => {
  const body = req.body as CreateTransactionRequest;
  if (!body.till_id || !body.shop_id || !body.items?.length || !body.payment_method) {
    res.status(400).json({ error: 'till_id, shop_id, items and payment_method are required' });
    return;
  }
  try {
    const result = svc.createSale(body, req.operator!.operator_id);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Sale failed' });
  }
});

router.post('/transactions/offline-sync', requireAuth, (req, res) => {
  const { queue } = req.body as { queue: svc.QueuedTransaction[] };
  if (!Array.isArray(queue)) {
    res.status(400).json({ error: 'queue must be an array' });
    return;
  }
  const results = svc.replayOfflineQueue(queue, req.operator!.operator_id);
  res.json(results);
});

router.get('/transactions', requireAuth, (req, res) => {
  const { shop_id, operator_id, till_id, date_from, date_to, status, limit, offset } = req.query;
  const results = svc.listTransactions({
    shop_id: shop_id ? Number(shop_id) : undefined,
    operator_id: operator_id ? Number(operator_id) : undefined,
    till_id: till_id as string | undefined,
    date_from: date_from as string | undefined,
    date_to: date_to as string | undefined,
    status: status as string | undefined,
    limit: limit ? Number(limit) : 50,
    offset: offset ? Number(offset) : 0,
  });
  res.json(results);
});

router.get('/transactions/:id', requireAuth, (req, res) => {
  const result = svc.getTransactionWithLines(Number(req.params.id));
  if (!result) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }
  res.json(result);
});

// ── Refunds ────────────────────────────────────────────────────────────────────
router.post('/transactions/:id/refund', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const body = req.body as RefundRequest;
  try {
    const result = svc.createRefund(Number(req.params.id), req.operator!.operator_id, req.operator!.till_id, body.items);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Refund failed' });
  }
});

// ── Hold / Recall ──────────────────────────────────────────────────────────────
router.post('/held-sales', requireAuth, (req, res) => {
  const { shop_id, basket, reference } = req.body;
  if (!shop_id || !basket) {
    res.status(400).json({ error: 'shop_id and basket are required' });
    return;
  }
  const held = svc.holdSale(req.operator!.till_id, req.operator!.operator_id, shop_id, basket, reference);
  res.status(201).json(held);
});

router.get('/held-sales', requireAuth, (req, res) => {
  const { till_id } = req.query;
  const tillId = (till_id as string | undefined) ?? req.operator!.till_id;
  res.json(svc.listHeldSales(tillId));
});

router.post('/held-sales/:id/recall', requireAuth, (req, res) => {
  const sale = svc.recallHeldSale(Number(req.params.id));
  if (!sale) {
    res.status(404).json({ error: 'Held sale not found' });
    return;
  }
  res.json(sale);
});

// ── Layaways ───────────────────────────────────────────────────────────────────
router.get('/layaways', requireAuth, (req, res) => {
  const { shop_id, status } = req.query;
  res.json(svc.listLayaways(shop_id ? Number(shop_id) : undefined, status as string | undefined));
});

router.post('/layaways', requireAuth, (req, res) => {
  const { customer_name, customer_phone, shop_id, total, deposit_paid, items } = req.body;
  if (!customer_name || !shop_id || total == null || deposit_paid == null || !items) {
    res.status(400).json({ error: 'customer_name, shop_id, total, deposit_paid and items are required' });
    return;
  }
  const layaway = svc.createLayaway(customer_name, customer_phone, req.operator!.operator_id, shop_id, total, deposit_paid, items);
  res.status(201).json(layaway);
});

router.post('/layaways/:id/payment', requireAuth, (req, res) => {
  const { amount } = req.body as { amount: number };
  if (amount == null || amount <= 0) {
    res.status(400).json({ error: 'amount must be a positive number' });
    return;
  }
  const layaway = svc.completeLayaway(Number(req.params.id), amount);
  if (!layaway) {
    res.status(404).json({ error: 'Layaway not found' });
    return;
  }
  res.json(layaway);
});

// ── Payouts ─────────────────────────────────────────────────────────────────────
router.post('/payouts', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { till_id, shop_id, amount, reason } = req.body;
  if (!till_id || !shop_id || amount == null) {
    res.status(400).json({ error: 'till_id, shop_id and amount are required' });
    return;
  }
  const payout = svc.createPayout(till_id, shop_id, req.operator!.operator_id, amount, reason);
  res.status(201).json(payout);
});

// ── Float declarations ────────────────────────────────────────────────────────
router.post('/float', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { till_id, shop_id, amount, type } = req.body;
  if (!till_id || !shop_id || amount == null || !type) {
    res.status(400).json({ error: 'till_id, shop_id, amount and type are required' });
    return;
  }
  const declaration = svc.declareFloat(till_id, shop_id, req.operator!.operator_id, amount, type);
  res.status(201).json(declaration);
});

export default router;
