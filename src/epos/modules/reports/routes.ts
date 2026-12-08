import { Router } from 'express';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';

const router = Router();

// All reports require back-office access + manager or above
const guard = [requireAuth, requireBackOffice, requireManager];

// GET /reports/dashboard
router.get('/reports/dashboard', requireAuth, requireBackOffice, (req, res) => {
  const { shop_id } = req.query;
  res.json(svc.dashboardSummary(shop_id ? Number(shop_id) : null));
});

// GET /reports/z-read?shop_id=1&date=2026-04-30
router.get('/reports/z-read', ...guard, (req, res) => {
  const { shop_id, date } = req.query;
  if (!shop_id || !date) {
    res.status(400).json({ error: 'shop_id and date are required' });
    return;
  }
  res.json(svc.generateZRead(Number(shop_id), date as string));
});

// GET /reports/sales-by-period?shop_id=1&date_from=2026-04-01&date_to=2026-04-30&granularity=day
router.get('/reports/sales-by-period', ...guard, (req, res) => {
  const { shop_id, date_from, date_to, granularity } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.salesByPeriod(
    shop_id ? Number(shop_id) : null,
    date_from as string,
    date_to as string,
    (granularity as svc.PeriodGranularity) ?? 'day',
  ));
});

// GET /reports/sales-by-category
router.get('/reports/sales-by-category', ...guard, (req, res) => {
  const { shop_id, date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.salesByCategory(shop_id ? Number(shop_id) : null, date_from as string, date_to as string));
});

// GET /reports/best-sellers
router.get('/reports/best-sellers', ...guard, (req, res) => {
  const { shop_id, date_from, date_to, limit } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.salesByProduct(shop_id ? Number(shop_id) : null, date_from as string, date_to as string, limit ? Number(limit) : 50));
});

// GET /reports/sales-by-operator
router.get('/reports/sales-by-operator', ...guard, (req, res) => {
  const { shop_id, date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.salesByOperator(shop_id ? Number(shop_id) : null, date_from as string, date_to as string));
});

// GET /reports/sales-by-payment
router.get('/reports/sales-by-payment', ...guard, (req, res) => {
  const { shop_id, date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.salesByPaymentMethod(shop_id ? Number(shop_id) : null, date_from as string, date_to as string));
});

// GET /reports/stock-valuation
router.get('/reports/stock-valuation', ...guard, (_req, res) => {
  res.json(svc.stockValuation());
});

// GET /reports/low-stock
router.get('/reports/low-stock', requireAuth, requireBackOffice, (req, res) => {
  const { threshold } = req.query;
  res.json(svc.lowStockReport(threshold ? Number(threshold) : undefined));
});

// GET /reports/zero-stock
router.get('/reports/zero-stock', requireAuth, requireBackOffice, (_req, res) => {
  res.json(svc.zeroStockReport());
});

// GET /reports/supplier-spend
router.get('/reports/supplier-spend', ...guard, (req, res) => {
  const { date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.supplierSpend(date_from as string, date_to as string));
});

// GET /reports/refunds
router.get('/reports/refunds', ...guard, (req, res) => {
  const { shop_id, date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.refundsReport(shop_id ? Number(shop_id) : null, date_from as string, date_to as string));
});

// GET /reports/discounts
router.get('/reports/discounts', ...guard, (req, res) => {
  const { shop_id, date_from, date_to } = req.query;
  if (!date_from || !date_to) {
    res.status(400).json({ error: 'date_from and date_to are required' });
    return;
  }
  res.json(svc.discountsReport(shop_id ? Number(shop_id) : null, date_from as string, date_to as string));
});

export default router;
