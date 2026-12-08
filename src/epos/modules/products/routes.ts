import { Router } from 'express';
import { getDb } from '../../db/connection.js';
import { requireAuth, requireBackOffice } from '../../middleware/auth.js';
import { requireManager, requireAdmin } from '../../middleware/permissions.js';
import * as svc from './service.js';
import type { StockAdjustmentRequest } from '../../types/index.js';

const router = Router();

// ── Products ──────────────────────────────────────────────────────────────────
router.get('/products', requireAuth, (req, res) => {
  const { q, category_id, supplier_id, hire, active, limit, offset } = req.query;
  const products = svc.searchProducts({
    query: q as string | undefined,
    category_id: category_id ? Number(category_id) : undefined,
    supplier_id: supplier_id ? Number(supplier_id) : undefined,
    hire_flag: hire !== undefined ? hire === 'true' : undefined,
    active_only: active !== 'false',
    limit: limit ? Number(limit) : 100,
    offset: offset ? Number(offset) : 0,
  });
  res.json(products);
});

router.get('/products/barcode/:barcode', requireAuth, (req, res) => {
  const product = svc.getProductByBarcode(req.params.barcode);
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json(product);
});

router.get('/products/:id', requireAuth, (req, res) => {
  const product = svc.getProductById(Number(req.params.id));
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json(product);
});

router.post('/products', requireAuth, requireBackOffice, requireManager, (req, res) => {
  try {
    const product = svc.createProduct(req.body);
    res.status(201).json(product);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create product' });
  }
});

router.patch('/products/:id', requireAuth, requireBackOffice, requireManager, (req, res) => {
  try {
    const product = svc.updateProduct(Number(req.params.id), req.body);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json(product);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed' });
  }
});

router.delete('/products/:id', requireAuth, requireBackOffice, requireAdmin, (req, res) => {
  const product = svc.updateProduct(Number(req.params.id), { active: false });
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json({ success: true });
});

// ── Variants ──────────────────────────────────────────────────────────────────
router.post('/products/:id/variants', requireAuth, requireBackOffice, requireManager, (req, res) => {
  try {
    const variant = svc.upsertVariant(Number(req.params.id), req.body);
    res.status(201).json(variant);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to upsert variant' });
  }
});

// ── Stock adjustment ──────────────────────────────────────────────────────────
router.post('/stock/adjust', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const body = req.body as StockAdjustmentRequest;
  const { product_id, variant_id, shop_id, new_qty, reason, notes } = body;

  if (product_id == null || shop_id == null || new_qty == null || !reason) {
    res.status(400).json({ error: 'product_id, shop_id, new_qty and reason are required' });
    return;
  }

  const db = getDb();
  const shop = db
    .prepare('SELECT code FROM shops WHERE shop_id = ?')
    .get(shop_id) as { code: 'CLW' | 'POOLE' } | undefined;

  if (!shop) {
    res.status(400).json({ error: 'Invalid shop_id' });
    return;
  }

  let vId = variant_id;
  if (!vId) {
    const v = db
      .prepare('SELECT variant_id FROM product_variants WHERE product_id = ? LIMIT 1')
      .get(product_id) as { variant_id: number } | undefined;
    if (!v) {
      res.status(400).json({ error: 'No variant found for this product' });
      return;
    }
    vId = v.variant_id;
  }

  try {
    const adj = svc.adjustStock(product_id, vId, shop.code, new_qty, reason, req.operator!.operator_id, shop_id, notes);
    res.status(201).json(adj);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Adjustment failed' });
  }
});

// ── Bulk price change ─────────────────────────────────────────────────────────
router.post('/products/bulk-price', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const { category_id, supplier_id, change_type, change_value } = req.body;
  if (!change_type || change_value == null) {
    res.status(400).json({ error: 'change_type and change_value are required' });
    return;
  }
  const changed = svc.bulkPriceChange({ category_id, supplier_id }, change_type, change_value);
  res.json({ products_updated: changed });
});

// ── Categories ────────────────────────────────────────────────────────────────
router.get('/categories', requireAuth, (_req, res) => {
  res.json(svc.listCategories());
});

router.post('/categories', requireAuth, requireBackOffice, requireManager, (req, res) => {
  const cat = svc.createCategory(req.body);
  res.status(201).json(cat);
});

// ── Suppliers ─────────────────────────────────────────────────────────────────
router.get('/suppliers', requireAuth, requireBackOffice, (req, res) => {
  const { active } = req.query;
  res.json(svc.listSuppliers(active !== 'false'));
});

router.post('/suppliers', requireAuth, requireBackOffice, requireManager, (req, res) => {
  if (!req.body.name) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  const supplier = svc.createSupplier(req.body);
  res.status(201).json(supplier);
});

export default router;
