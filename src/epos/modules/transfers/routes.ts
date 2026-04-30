import { Router } from 'express';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';
import type { CreateTransferRequest } from '../../types/index.js';

const router = Router();

router.get('/transfers', requireAuth, requireBackOffice, (req, res) => {
  const { from_shop_id, to_shop_id, status, limit, offset } = req.query;
  const transfers = svc.listTransfers({
    from_shop_id: from_shop_id ? Number(from_shop_id) : undefined,
    to_shop_id: to_shop_id ? Number(to_shop_id) : undefined,
    status: status as string | undefined,
    limit: limit ? Number(limit) : 50,
    offset: offset ? Number(offset) : 0,
  });
  res.json(transfers);
});

router.get('/transfers/:id', requireAuth, requireBackOffice, (req, res) => {
  const transfer = svc.getTransferById(Number(req.params.id));
  if (!transfer) {
    res.status(404).json({ error: 'Transfer not found' });
    return;
  }
  res.json(transfer);
});

router.post('/transfers', requireAuth, (req, res) => {
  const body = req.body as CreateTransferRequest;
  if (!body.from_shop_id || !body.to_shop_id || !body.lines?.length) {
    res.status(400).json({ error: 'from_shop_id, to_shop_id and lines are required' });
    return;
  }
  try {
    const transfer = svc.createTransfer(body, req.operator!.operator_id);
    res.status(201).json(transfer);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create transfer' });
  }
});

router.post('/transfers/:id/dispatch', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const transfer = svc.dispatchTransfer(Number(req.params.id), req.operator!.operator_id);
  if (!transfer) {
    res.status(404).json({ error: 'Transfer not found or not in pending state' });
    return;
  }
  res.json(transfer);
});

router.post('/transfers/:id/receive', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const transfer = svc.receiveTransfer(Number(req.params.id), req.operator!.operator_id);
  if (!transfer) {
    res.status(404).json({ error: 'Transfer not found or not in transit' });
    return;
  }
  res.json(transfer);
});

router.post('/transfers/:id/cancel', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const transfer = svc.cancelTransfer(Number(req.params.id));
  if (!transfer) {
    res.status(404).json({ error: 'Transfer not found or cannot be cancelled' });
    return;
  }
  res.json(transfer);
});

export default router;
