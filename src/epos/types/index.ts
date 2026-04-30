// ── Domain enums ────────────────────────────────────────────────────────────
export type Role = 'Admin' | 'Manager' | 'Staff';
export type ShopCode = 'CLW' | 'POOLE';
export type PaymentMethod = 'cash' | 'card' | 'contactless';
export type TransactionStatus = 'complete' | 'refunded' | 'voided' | 'layaway';
export type TransferStatus = 'pending' | 'in_transit' | 'received' | 'cancelled';
export type HireStatus = 'active' | 'returned' | 'overdue' | 'forfeited';
export type LayawayStatus = 'active' | 'collected' | 'cancelled';
export type DeliveryStatus = 'draft' | 'complete';
export type MagentoOrderStatus = 'pending' | 'picked' | 'dispatched' | 'collected' | 'cancelled';
export type FulfillmentType = 'delivery' | 'click_collect';
export type SyncDirection = 'push' | 'pull';
export type SyncStatus = 'success' | 'error';
export type AdjustmentReason = 'damage' | 'theft' | 'counting_error' | 'transfer' | 'correction';
export type FloatType = 'open' | 'close';

// ── Core entities ────────────────────────────────────────────────────────────
export interface Shop {
  shop_id: number;
  name: string;
  code: ShopCode;
}

export interface Operator {
  operator_id: number;
  employee_id: string;
  name: string;
  pin_hash: string;
  role: Role;
  home_shop_id: number;
  backoffice_access: boolean;
  active: boolean;
  created_by: number | null;
  created_at: string;
}

export type SafeOperator = Omit<Operator, 'pin_hash'>;

export interface Category {
  category_id: number;
  name: string;
  parent_id: number | null;
  colour: string | null;
  sort_order: number;
}

export interface Supplier {
  supplier_id: number;
  name: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
}

export interface Product {
  product_id: number;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  category_id: number | null;
  price: number;
  cost_price: number | null;
  vat_rate: number;
  supplier_id: number | null;
  hire_flag: boolean;
  active: boolean;
  magento_product_id: string | null;
  magento_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductVariant {
  variant_id: number;
  product_id: number;
  size: string | null;
  colour: string | null;
  barcode_variant: string | null;
  stock_clw: number;
  stock_poole: number;
  reorder_point: number;
}

export interface ProductWithVariants extends Product {
  variants: ProductVariant[];
  category_name?: string;
  supplier_name?: string;
}

export interface Transaction {
  transaction_id: number;
  till_id: string;
  shop_id: number;
  operator_id: number;
  customer_id: string;
  datetime: string;
  subtotal: number;
  discount_amount: number;
  total: number;
  vat: number;
  payment_method: PaymentMethod;
  cash_tendered: number | null;
  change_given: number | null;
  status: TransactionStatus;
  magento_order_id: string | null;
  notes: string | null;
  refund_of: number | null;
}

export interface TransactionLine {
  line_id: number;
  transaction_id: number;
  product_id: number;
  variant_id: number | null;
  qty: number;
  unit_price: number;
  line_total: number;
  discount: number;
  hire_flag: boolean;
}

export interface HeldSale {
  held_id: number;
  till_id: string;
  operator_id: number;
  shop_id: number;
  reference: string | null;
  created_at: string;
  basket_json: string;
}

export interface Layaway {
  layaway_id: number;
  customer_name: string;
  customer_phone: string | null;
  operator_id: number;
  shop_id: number;
  total: number;
  deposit_paid: number;
  balance: number;
  status: LayawayStatus;
  created_at: string;
  completed_at: string | null;
  items_json: string;
}

export interface Delivery {
  delivery_id: number;
  supplier_id: number | null;
  supplier_name: string;
  shop_id: number;
  operator_id: number;
  datetime: string;
  invoice_ref: string | null;
  total_cost: number;
  notes: string | null;
  status: DeliveryStatus;
}

export interface DeliveryLine {
  line_id: number;
  delivery_id: number;
  product_id: number;
  variant_id: number | null;
  qty_received: number;
  cost_price: number | null;
}

export interface StockTransfer {
  transfer_id: number;
  from_shop_id: number;
  to_shop_id: number;
  requested_by: number;
  dispatched_by: number | null;
  received_by: number | null;
  date_requested: string;
  date_dispatched: string | null;
  date_received: string | null;
  status: TransferStatus;
  notes: string | null;
}

export interface StockTransferLine {
  line_id: number;
  transfer_id: number;
  product_id: number;
  variant_id: number | null;
  qty: number;
}

export interface HireRecord {
  hire_id: number;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  product_id: number;
  variant_id: number | null;
  hire_date: string;
  return_date: string;
  actual_return_date: string | null;
  hire_fee: number;
  deposit_amount: number;
  deposit_returned: boolean;
  deposit_returned_date: string | null;
  status: HireStatus;
  operator_id: number;
  transaction_id: number | null;
  notes: string | null;
}

export interface StockAdjustment {
  adjustment_id: number;
  product_id: number;
  variant_id: number | null;
  shop_id: number;
  operator_id: number;
  qty_before: number;
  qty_after: number;
  reason: AdjustmentReason;
  notes: string | null;
  created_at: string;
}

export interface MagentoSyncLog {
  sync_id: number;
  product_id: number;
  direction: SyncDirection;
  old_qty: number | null;
  new_qty: number | null;
  magento_order_id: string | null;
  timestamp: string;
  status: SyncStatus;
  error_message: string | null;
}

export interface MagentoOrder {
  order_id: number;
  magento_order_id: string;
  magento_order_number: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  order_date: string;
  total: number;
  status: MagentoOrderStatus;
  fulfillment_type: FulfillmentType;
  collection_shop_id: number | null;
  tracking_number: string | null;
  dispatched_at: string | null;
  collected_at: string | null;
  picked_by: number | null;
  dispatched_by: number | null;
  items_json: string;
  notes: string | null;
}

export interface Till {
  till_id: string;
  shop_id: number;
  name: string;
  active: boolean;
}

export interface Payout {
  payout_id: number;
  till_id: string;
  shop_id: number;
  operator_id: number;
  amount: number;
  reason: string | null;
  datetime: string;
}

export interface FloatDeclaration {
  id: number;
  till_id: string;
  shop_id: number;
  operator_id: number;
  amount: number;
  type: FloatType;
  datetime: string;
}

// ── API request / response shapes ────────────────────────────────────────────
export interface LoginRequest {
  pin: string;
  till_id: string;
}

export interface LoginResponse {
  token: string;
  operator: SafeOperator;
  shop: Shop;
}

export interface AuthPayload {
  operator_id: number;
  employee_id: string;
  name: string;
  role: Role;
  home_shop_id: number;
  backoffice_access: boolean;
  till_id: string;
  iat?: number;
  exp?: number;
}

export interface BasketItem {
  product_id: number;
  variant_id: number | null;
  qty: number;
  unit_price: number;
  name: string;
  size?: string | null;
  hire_flag: boolean;
  discount?: number;
}

export interface CreateTransactionRequest {
  till_id: string;
  shop_id: number;
  customer_id?: string;
  items: BasketItem[];
  payment_method: PaymentMethod;
  cash_tendered?: number;
  discount_amount?: number;
  magento_order_id?: string;
  notes?: string;
}

export interface RefundRequest {
  original_transaction_id: number;
  items?: { line_id: number; qty: number }[];
  reason?: string;
}

export interface CreateDeliveryRequest {
  supplier_id?: number;
  supplier_name: string;
  shop_id: number;
  invoice_ref?: string;
  notes?: string;
  lines: {
    product_id: number;
    variant_id?: number;
    qty_received: number;
    cost_price?: number;
  }[];
}

export interface CreateHireRequest {
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  product_id: number;
  variant_id?: number;
  hire_date: string;
  return_date: string;
  hire_fee: number;
  deposit_amount: number;
  transaction_id?: number;
  notes?: string;
}

export interface CreateTransferRequest {
  from_shop_id: number;
  to_shop_id: number;
  notes?: string;
  lines: {
    product_id: number;
    variant_id?: number;
    qty: number;
  }[];
}

export interface StockAdjustmentRequest {
  product_id: number;
  variant_id?: number;
  shop_id: number;
  new_qty: number;
  reason: AdjustmentReason;
  notes?: string;
}

// ── Report shapes ────────────────────────────────────────────────────────────
export interface ZReadReport {
  shop_id: number;
  shop_name: string;
  till_id?: string;
  date: string;
  opening_float: number;
  gross_sales: number;
  transaction_count: number;
  avg_transaction_value: number;
  items_sold: number;
  cash_total: number;
  card_total: number;
  contactless_total: number;
  refunds_total: number;
  vat_collected: number;
  net_sales: number;
  discounts_total: number;
  payouts_total: number;
  expected_cash_in_drawer: number;
}

export interface SalesByPeriodRow {
  period: string;
  transaction_count: number;
  gross_sales: number;
  net_sales: number;
  vat: number;
  refunds: number;
}

export interface SalesByCategoryRow {
  category_name: string;
  qty_sold: number;
  gross_sales: number;
}

export interface SalesByProductRow {
  product_id: number;
  sku: string;
  name: string;
  qty_sold: number;
  gross_sales: number;
}

export interface SalesByOperatorRow {
  operator_id: number;
  name: string;
  transaction_count: number;
  gross_sales: number;
}

export interface StockValuationRow {
  product_id: number;
  sku: string;
  name: string;
  stock_clw: number;
  stock_poole: number;
  total_stock: number;
  cost_price: number | null;
  price: number;
  cost_value: number;
  retail_value: number;
}

export interface LowStockRow {
  product_id: number;
  sku: string;
  name: string;
  shop: string;
  stock: number;
  reorder_point: number;
}

export interface SupplierSpendRow {
  supplier_id: number;
  supplier_name: string;
  delivery_count: number;
  total_spend: number;
}
