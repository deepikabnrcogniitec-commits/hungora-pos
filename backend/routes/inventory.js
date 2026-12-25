const router = require('express').Router();
const c = require('../controllers/inventoryController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { z, id, money, text, required, optionalId, optionalPhone, bool, page, range, params, ymd, gstin } = require('../validators/common');

const qty = z.coerce.number().positive('Enter a quantity').max(1_000_000);
const item = z.object({
  name: required(80), unit: z.enum(['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'dozen', 'bottle']), threshold: z.coerce.number().min(0).max(1e6), reorderQuantity: z.coerce.number().min(0).max(1e6), price: money,
  category: z.enum(['vegetables', 'meat', 'dairy', 'grains', 'spices', 'beverages', 'packaging', 'other']), supplier: text(120), supplierRef: optionalId, sku: text(30),
});
const line = z.object({ inventory: id, quantity: qty, unitCost: money, taxPercent: z.coerce.number().min(0).max(100).default(0) });
const supplier = z.object({ name: required(120), contactPerson: text(80), phone: optionalPhone, email: z.union([z.literal(''), z.string().trim().email()]), gstin, address: text(300), notes: text(300), paymentTermsDays: z.coerce.number().int().min(0).max(365), isActive: z.boolean() }).partial();
const po = z.object({ supplier: id, items: z.array(line).min(1).max(200), expectedOn: z.union([ymd, z.null(), z.literal('').transform(() => null)]).optional(), notes: text(300).optional(), placeOrder: z.boolean().optional() });
const expiry = z.union([ymd.transform((d) => new Date(`${d}T23:59:59+05:30`)), z.null(), z.literal('').transform(() => null)]).optional();

router.use(protect);
const view = can(P.VIEW_INVENTORY, P.MANAGE_INVENTORY, P.MANAGE_MENU);
const manage = can(P.MANAGE_INVENTORY);
const buy = can(P.MANAGE_PURCHASES);

router.get('/low-stock', view, c.low);
router.get('/stats', view, c.stats);
router.get('/movements', view, validate({ query: z.object({ ...page, ...range, inventory: id.optional(), type: text(20).optional() }) }), c.movements);
router.get('/expiring', view, validate({ query: z.object({ days: z.coerce.number().int().min(0).max(365).optional() }) }), c.expiring);
router.post('/batches/:id/write-off', manage, validate(params), c.writeOff);
router.get('/suppliers', can(P.VIEW_INVENTORY, P.MANAGE_PURCHASES), validate({ query: z.object({ all: bool.optional() }) }), c.suppliers);
router.post('/suppliers', buy, validate({ body: supplier.required({ name: true }) }), c.createSupplier);
router.put('/suppliers/:id', buy, validate({ ...params, body: supplier }), c.updateSupplier);
router.get('/purchase-orders', buy, validate({ query: z.object({ ...page, status: text(60).optional() }) }), c.purchaseOrders);
router.post('/purchase-orders', buy, validate({ body: po }), c.createPurchaseOrder);
router.put('/purchase-orders/:id', buy, validate({ ...params, body: po.partial() }), c.updatePurchaseOrder);
router.post('/purchase-orders/:id/cancel', buy, validate(params), c.cancelPurchaseOrder);
router.get('/purchases', buy, validate({ query: z.object({ ...page, supplier: id.optional() }) }), c.purchases);
router.post('/purchases', buy, validate({ body: z.object({ purchaseOrder: optionalId, supplier: optionalId, supplierInvoice: text(60).optional(), notes: text(300).optional(), items: z.array(line.extend({ batchNo: text(40).optional(), expiryDate: expiry })).min(1).max(200) }) }), c.receive);

router.get('/', view, validate({ query: z.object({ q: text(80).optional(), category: text(20).optional(), lowStock: bool.optional() }) }), c.list);
router.post('/', manage, validate({ body: item.partial().required({ name: true, unit: true }).extend({ currentStock: z.coerce.number().min(0).max(1e6).optional() }) }), c.create);
router.get('/:id', view, validate(params), c.get);
router.put('/:id', manage, validate({ ...params, body: item.partial() }), c.update);
router.post('/:id/move', manage, validate({ ...params, body: z.object({ type: z.enum(['stock_in', 'stock_out', 'adjustment', 'wastage']), quantity: qty.optional(), countedStock: z.coerce.number().min(0).max(1e6).optional(), reason: required(200) }) }), c.move);
router.patch('/:id/stock', manage, validate(params), c.legacyStock);
router.delete('/:id', manage, validate(params), c.archive);

module.exports = router;
