import { Router } from 'express';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager } from '../../middleware/permissions.js';
import * as svc from './service.js';

const router = Router();

// GET /deliveries/lookup/:barcode — look up product for booking-on screen
router.get('/deliveries/lookup/:barcode', requireAuth, requireBackOffice, (req, res) => {
  const product = svc.lookupProductForBookingOn(req.params.barcode);
  res.json({ found: !!product, product });
});

// GET /deliveries
router.get('/deliveries', requireAuth, requireBackOffice, (req, res) => {
  const { shop_id, supplier_id, date_from, date_to, limit, offset } = req.query;
  const deliveries = svc.listDeliveries({
    shop_id: shop_id ? Number(shop_id) : undefined,
    supplier_id: supplier_id ? Number(supplier_id) : undefined,
    date_from: date_from as string | undefined,
    date_to: date_to as string | undefined,
    limit: limit ? Number(limit) : 50,
    offset: offset ? Number(offset) : 0,
  });
  res.json(deliveries);
});

// GET /deliveries/:id
router.get('/deliveries/:id', requireAuth, requireBackOffice, (req, res) => {
  const delivery = svc.getDeliveryById(Number(req.params.id));
  if (!delivery) {
    res.status(404).json({ error: 'Delivery not found' });
    return;
  }
  res.json(delivery);
});

// POST /deliveries — create and complete a delivery (books on stock)
router.post('/deliveries', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { supplier_id, supplier_name, shop_id, invoice_ref, notes, lines } = req.body;
  if (!supplier_name || !shop_id || !lines?.length) {
    res.status(400).json({ error: 'supplier_name, shop_id and lines are required' });
    return;
  }
  try {
    const delivery = svc.createDelivery({
      supplier_id,
      supplier_name,
      shop_id,
      invoice_ref,
      notes,
      operator_id: req.operator!.operator_id,
      lines,
    });
    res.status(201).json(delivery);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Delivery failed' });
  }
});

export default router;
