import bcrypt from 'bcryptjs';
import { getDb } from './connection.js';

const DDL = `
CREATE TABLE IF NOT EXISTS shops (
  shop_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  code      TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS categories (
  category_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  parent_id   INTEGER REFERENCES categories(category_id),
  colour      TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers (
  supplier_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  contact     TEXT,
  email       TEXT,
  phone       TEXT,
  address     TEXT,
  notes       TEXT,
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS operators (
  operator_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id       TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  pin_hash          TEXT NOT NULL,
  role              TEXT NOT NULL DEFAULT 'Staff',
  home_shop_id      INTEGER REFERENCES shops(shop_id),
  backoffice_access INTEGER NOT NULL DEFAULT 0,
  active            INTEGER NOT NULL DEFAULT 1,
  created_by        INTEGER REFERENCES operators(operator_id),
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  product_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sku               TEXT NOT NULL UNIQUE,
  barcode           TEXT UNIQUE,
  name              TEXT NOT NULL,
  description       TEXT,
  category_id       INTEGER REFERENCES categories(category_id),
  price             REAL NOT NULL DEFAULT 0,
  cost_price        REAL,
  vat_rate          REAL NOT NULL DEFAULT 20.0,
  supplier_id       INTEGER REFERENCES suppliers(supplier_id),
  hire_flag         INTEGER NOT NULL DEFAULT 0,
  active            INTEGER NOT NULL DEFAULT 1,
  magento_product_id  TEXT,
  magento_synced_at   TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_variants (
  variant_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id      INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
  size            TEXT,
  colour          TEXT,
  barcode_variant TEXT UNIQUE,
  stock_clw       INTEGER NOT NULL DEFAULT 0,
  stock_poole     INTEGER NOT NULL DEFAULT 0,
  reorder_point   INTEGER NOT NULL DEFAULT 5
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);

CREATE TABLE IF NOT EXISTS tills (
  till_id  TEXT PRIMARY KEY,
  shop_id  INTEGER NOT NULL REFERENCES shops(shop_id),
  name     TEXT NOT NULL,
  active   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS transactions (
  transaction_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  till_id         TEXT NOT NULL,
  shop_id         INTEGER NOT NULL REFERENCES shops(shop_id),
  operator_id     INTEGER NOT NULL REFERENCES operators(operator_id),
  customer_id     TEXT NOT NULL DEFAULT '100',
  datetime        TEXT NOT NULL DEFAULT (datetime('now')),
  subtotal        REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  total           REAL NOT NULL DEFAULT 0,
  vat             REAL NOT NULL DEFAULT 0,
  payment_method  TEXT NOT NULL,
  cash_tendered   REAL,
  change_given    REAL,
  status          TEXT NOT NULL DEFAULT 'complete',
  magento_order_id TEXT,
  notes           TEXT,
  refund_of       INTEGER REFERENCES transactions(transaction_id)
);

CREATE INDEX IF NOT EXISTS idx_transactions_datetime ON transactions(datetime);
CREATE INDEX IF NOT EXISTS idx_transactions_shop ON transactions(shop_id);
CREATE INDEX IF NOT EXISTS idx_transactions_operator ON transactions(operator_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);

CREATE TABLE IF NOT EXISTS transaction_lines (
  line_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id  INTEGER NOT NULL REFERENCES transactions(transaction_id),
  product_id      INTEGER NOT NULL REFERENCES products(product_id),
  variant_id      INTEGER REFERENCES product_variants(variant_id),
  qty             INTEGER NOT NULL DEFAULT 1,
  unit_price      REAL NOT NULL,
  line_total      REAL NOT NULL,
  discount        REAL NOT NULL DEFAULT 0,
  hire_flag       INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_tx_lines_transaction ON transaction_lines(transaction_id);
CREATE INDEX IF NOT EXISTS idx_tx_lines_product ON transaction_lines(product_id);

CREATE TABLE IF NOT EXISTS held_sales (
  held_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  till_id     TEXT NOT NULL,
  operator_id INTEGER NOT NULL REFERENCES operators(operator_id),
  shop_id     INTEGER NOT NULL REFERENCES shops(shop_id),
  reference   TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  basket_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS layaways (
  layaway_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  operator_id   INTEGER NOT NULL REFERENCES operators(operator_id),
  shop_id       INTEGER NOT NULL REFERENCES shops(shop_id),
  total         REAL NOT NULL,
  deposit_paid  REAL NOT NULL DEFAULT 0,
  balance       REAL NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at  TEXT,
  items_json    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deliveries (
  delivery_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id   INTEGER REFERENCES suppliers(supplier_id),
  supplier_name TEXT NOT NULL,
  shop_id       INTEGER NOT NULL REFERENCES shops(shop_id),
  operator_id   INTEGER NOT NULL REFERENCES operators(operator_id),
  datetime      TEXT NOT NULL DEFAULT (datetime('now')),
  invoice_ref   TEXT,
  total_cost    REAL NOT NULL DEFAULT 0,
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'draft'
);

CREATE TABLE IF NOT EXISTS delivery_lines (
  line_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_id  INTEGER NOT NULL REFERENCES deliveries(delivery_id),
  product_id   INTEGER NOT NULL REFERENCES products(product_id),
  variant_id   INTEGER REFERENCES product_variants(variant_id),
  qty_received INTEGER NOT NULL DEFAULT 0,
  cost_price   REAL
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  transfer_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  from_shop_id   INTEGER NOT NULL REFERENCES shops(shop_id),
  to_shop_id     INTEGER NOT NULL REFERENCES shops(shop_id),
  requested_by   INTEGER NOT NULL REFERENCES operators(operator_id),
  dispatched_by  INTEGER REFERENCES operators(operator_id),
  received_by    INTEGER REFERENCES operators(operator_id),
  date_requested TEXT NOT NULL DEFAULT (datetime('now')),
  date_dispatched TEXT,
  date_received  TEXT,
  status         TEXT NOT NULL DEFAULT 'pending',
  notes          TEXT
);

CREATE TABLE IF NOT EXISTS stock_transfer_lines (
  line_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_id INTEGER NOT NULL REFERENCES stock_transfers(transfer_id),
  product_id  INTEGER NOT NULL REFERENCES products(product_id),
  variant_id  INTEGER REFERENCES product_variants(variant_id),
  qty         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS hire_records (
  hire_id               INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name         TEXT NOT NULL,
  customer_phone        TEXT,
  customer_email        TEXT,
  product_id            INTEGER NOT NULL REFERENCES products(product_id),
  variant_id            INTEGER REFERENCES product_variants(variant_id),
  hire_date             TEXT NOT NULL,
  return_date           TEXT NOT NULL,
  actual_return_date    TEXT,
  hire_fee              REAL NOT NULL DEFAULT 0,
  deposit_amount        REAL NOT NULL DEFAULT 0,
  deposit_returned      INTEGER NOT NULL DEFAULT 0,
  deposit_returned_date TEXT,
  status                TEXT NOT NULL DEFAULT 'active',
  operator_id           INTEGER NOT NULL REFERENCES operators(operator_id),
  transaction_id        INTEGER REFERENCES transactions(transaction_id),
  notes                 TEXT
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  adjustment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id    INTEGER NOT NULL REFERENCES products(product_id),
  variant_id    INTEGER REFERENCES product_variants(variant_id),
  shop_id       INTEGER NOT NULL REFERENCES shops(shop_id),
  operator_id   INTEGER NOT NULL REFERENCES operators(operator_id),
  qty_before    INTEGER NOT NULL,
  qty_after     INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  notes         TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS magento_sync_log (
  sync_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id       INTEGER NOT NULL REFERENCES products(product_id),
  direction        TEXT NOT NULL,
  old_qty          INTEGER,
  new_qty          INTEGER,
  magento_order_id TEXT,
  timestamp        TEXT NOT NULL DEFAULT (datetime('now')),
  status           TEXT NOT NULL,
  error_message    TEXT
);

CREATE TABLE IF NOT EXISTS magento_orders (
  order_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  magento_order_id    TEXT NOT NULL UNIQUE,
  magento_order_number TEXT NOT NULL,
  customer_name       TEXT,
  customer_email      TEXT,
  customer_phone      TEXT,
  order_date          TEXT NOT NULL,
  total               REAL NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'pending',
  fulfillment_type    TEXT NOT NULL DEFAULT 'delivery',
  collection_shop_id  INTEGER REFERENCES shops(shop_id),
  tracking_number     TEXT,
  dispatched_at       TEXT,
  collected_at        TEXT,
  picked_by           INTEGER REFERENCES operators(operator_id),
  dispatched_by       INTEGER REFERENCES operators(operator_id),
  items_json          TEXT NOT NULL DEFAULT '[]',
  notes               TEXT
);

CREATE TABLE IF NOT EXISTS payouts (
  payout_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  till_id     TEXT NOT NULL,
  shop_id     INTEGER NOT NULL REFERENCES shops(shop_id),
  operator_id INTEGER NOT NULL REFERENCES operators(operator_id),
  amount      REAL NOT NULL,
  reason      TEXT,
  datetime    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS float_declarations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  till_id     TEXT NOT NULL,
  shop_id     INTEGER NOT NULL REFERENCES shops(shop_id),
  operator_id INTEGER NOT NULL REFERENCES operators(operator_id),
  amount      REAL NOT NULL,
  type        TEXT NOT NULL DEFAULT 'open',
  datetime    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function initSchema(): void {
  const db = getDb();
  db.exec(DDL);
  seedReferenceData(db);
}

function seedReferenceData(db: Database.Database): void {
  // Shops
  const shopCount = (db.prepare('SELECT COUNT(*) AS n FROM shops').get() as { n: number }).n;
  if (shopCount === 0) {
    db.prepare('INSERT INTO shops (name, code) VALUES (?, ?)').run('CLW (Christchurch)', 'CLW');
    db.prepare('INSERT INTO shops (name, code) VALUES (?, ?)').run('Poole', 'POOLE');
  }

  // Default tills
  const tillCount = (db.prepare('SELECT COUNT(*) AS n FROM tills').get() as { n: number }).n;
  if (tillCount === 0) {
    const clwId = (db.prepare('SELECT shop_id FROM shops WHERE code = ?').get('CLW') as { shop_id: number }).shop_id;
    const pooleId = (db.prepare('SELECT shop_id FROM shops WHERE code = ?').get('POOLE') as { shop_id: number }).shop_id;
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('CLW-T1', clwId, 'CLW Till 1');
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('CLW-T2', clwId, 'CLW Till 2');
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('CLW-T3', clwId, 'CLW Till 3');
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('POOLE-T1', pooleId, 'Poole Till 1');
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('POOLE-T2', pooleId, 'Poole Till 2');
    db.prepare('INSERT INTO tills (till_id, shop_id, name) VALUES (?, ?, ?)').run('POOLE-T3', pooleId, 'Poole Till 3');
  }

  // Categories
  const catCount = (db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number }).n;
  if (catCount === 0) {
    const cats = [
      { name: 'Costumes',     colour: '#1565C0', sort_order: 1 },
      { name: 'Accessories',  colour: '#00838F', sort_order: 2 },
      { name: 'Wigs',         colour: '#6A1B9A', sort_order: 3 },
      { name: 'Makeup',       colour: '#C62828', sort_order: 4 },
      { name: 'Balloons',     colour: '#F9A825', sort_order: 5 },
      { name: 'Party Goods',  colour: '#EF6C00', sort_order: 6 },
      { name: 'Hire',         colour: '#2E7D32', sort_order: 7 },
      { name: 'Sale Items',   colour: '#AD1457', sort_order: 8 },
      { name: 'Miscellaneous', colour: '#546E7A', sort_order: 9 },
    ];
    const ins = db.prepare('INSERT INTO categories (name, colour, sort_order) VALUES (?, ?, ?)');
    for (const c of cats) ins.run(c.name, c.colour, c.sort_order);
  }

  // Default system settings
  const settingCount = (db.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number }).n;
  if (settingCount === 0) {
    const defaults: [string, string][] = [
      ['magento_sync_enabled', 'false'],
      ['magento_base_url', ''],
      ['magento_api_token', ''],
      ['magento_sync_interval_ms', '60000'],
      ['magento_stock_feed', 'total'],
      ['magento_show_stock_numbers', 'true'],
      ['magento_low_stock_threshold', '5'],
      ['till_idle_timeout_ms', '300000'],
      ['low_stock_alert_threshold', '5'],
      ['student_discount_percent', '10'],
      ['opening_float_default', '100'],
    ];
    const ins = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of defaults) ins.run(k, v);
  }

  // Default Admin operator (PIN: 1234 — must be changed on first login)
  const opCount = (db.prepare('SELECT COUNT(*) AS n FROM operators').get() as { n: number }).n;
  if (opCount === 0) {
    const clwShop = db.prepare('SELECT shop_id FROM shops WHERE code = ?').get('CLW') as { shop_id: number };
    const pinHash = bcrypt.hashSync('1234', 10);
    db.prepare(
      `INSERT INTO operators (employee_id, name, pin_hash, role, home_shop_id, backoffice_access, active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('00001', 'Admin', pinHash, 'Admin', clwShop.shop_id, 1, 1);
  }
}

// Re-export Database type for use in services
export type { Database };
import type Database from 'better-sqlite3';
