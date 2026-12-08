import { Router } from 'express';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';
import type { CreateHireRequest } from '../../types/index.js';

const router = Router();

router.get('/hire', requireAuth, requireBackOffice, (req, res) => {
  const { status, overdue } = req.query;
  const hires = svc.listHires({
    status: status as svc.HireQuery['status'],
    overdue_only: overdue === 'true',
  });
  res.json(hires);
});

router.get('/hire/summary', requireAuth, requireBackOffice, (_req, res) => {
  res.json(svc.hireSummary());
});

router.get('/hire/:id', requireAuth, requireBackOffice, (req, res) => {
  const hire = svc.getHireById(Number(req.params.id));
  if (!hire) {
    res.status(404).json({ error: 'Hire record not found' });
    return;
  }
  res.json(hire);
});

router.post('/hire', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const body = req.body as CreateHireRequest;
  if (!body.customer_name || !body.product_id || !body.hire_date || !body.return_date) {
    res.status(400).json({ error: 'customer_name, product_id, hire_date and return_date are required' });
    return;
  }
  try {
    const hire = svc.createHire(body, req.operator!.operator_id);
    res.status(201).json(hire);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create hire record' });
  }
});

router.post('/hire/:id/return', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { deposit_returned } = req.body as { deposit_returned: boolean };
  const hire = svc.markReturned(Number(req.params.id), deposit_returned ?? false);
  if (!hire) {
    res.status(404).json({ error: 'Hire record not found' });
    return;
  }
  res.json(hire);
});

router.post('/hire/:id/forfeit', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const hire = svc.forfeitDeposit(Number(req.params.id));
  if (!hire) {
    res.status(404).json({ error: 'Hire record not found' });
    return;
  }
  res.json(hire);
});

export default router;
