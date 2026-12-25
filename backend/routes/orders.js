const router = require('express').Router();
const c = require('../controllers/orderController');
const agg = require('../controllers/aggregatorController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const v = require('../validators/orders');
const { z, id, required, params } = require('../validators/common');

router.use(protect);

// Kitchen item routes from the original app; the KDS uses /api/kots.
router.get('/kitchen', can(P.VIEW_KITCHEN), c.kitchenItems);
router.patch('/kitchen/:id/status', can(P.UPDATE_KITCHEN_STATUS), validate(params), c.kitchenItemStatus);

router.get('/online', can(P.VIEW_ONLINE_ORDERS), agg.listOrders);
router.post('/:id/accept', can(P.ACCEPT_ONLINE_ORDERS), validate(v.ref), agg.acceptOrder);
router.post('/:id/reject', can(P.ACCEPT_ONLINE_ORDERS), validate(v.ref), validate({ body: z.object({ reason: required(200) }) }), agg.rejectOrder);

router.get('/', can(P.VIEW_ORDERS, P.VIEW_BILLING), validate(v.list), c.list);
router.post('/', can(P.CREATE_ORDER), validate(v.create), c.create);
router.post('/refunds/:id/complete', can(P.PROCESS_REFUND), validate({ params: z.object({ id }), body: z.object({ reference: required(80) }) }), c.completeRefund);
router.get('/:id', can(P.VIEW_ORDERS, P.VIEW_BILLING), validate(v.ref), c.get);
router.get('/:id/receipt', can(P.VIEW_BILLING, P.VIEW_ORDERS), validate(v.ref), c.receipt);
router.post('/:id/print', can(P.VIEW_BILLING), validate(v.ref), c.printBill);

router.patch('/:id', can(P.EDIT_ORDER), validate(v.details), c.details);
router.post('/:id/items', can(P.EDIT_ORDER), validate(v.addItems), c.addItems);
router.patch('/:id/items/:itemId', can(P.EDIT_ORDER), validate({ params: v.itemRef, ...v.updateItem }), c.updateItem);
// Cancelling needs cancel_order, or a manager's approval in the request body.
router.post('/:id/items/:itemId/cancel', can(P.EDIT_ORDER, P.CANCEL_ORDER), validate({ params: v.itemRef, ...v.cancelItem }), c.cancelItem);
router.post('/:id/cancel', can(P.EDIT_ORDER, P.CANCEL_ORDER), validate(v.cancel), c.cancel);
router.post('/:id/hold', can(P.EDIT_ORDER), validate(v.ref), c.hold);
router.post('/:id/resume', can(P.EDIT_ORDER), validate(v.send), c.resume);
router.post('/:id/send', can(P.EDIT_ORDER), validate(v.ref), c.send);
router.post('/:id/serve', can(P.EDIT_ORDER), validate(v.ref), c.serve);
router.post('/:id/split', can(P.EDIT_ORDER), validate(v.split), c.split);
router.post('/:id/merge', can(P.EDIT_ORDER), validate(v.merge), c.merge);
router.post('/:id/transfer', can(P.EDIT_ORDER), validate(v.transfer), c.transfer);
router.patch('/:id/status', can(P.EDIT_ORDER), validate(v.ref), c.legacyStatus);

router.put('/:id/discount', can(P.EDIT_ORDER, P.PROCESS_PAYMENT), validate(v.discount), c.discount);
router.put('/:id/customer-discount', can(P.APPLY_DISCOUNT, P.PROCESS_PAYMENT), validate(v.ref), c.customerDiscount);
router.put('/:id/coupon', can(P.APPLY_DISCOUNT, P.PROCESS_PAYMENT), validate(v.coupon), c.coupon);
router.put('/:id/loyalty', can(P.PROCESS_PAYMENT), validate(v.loyalty), c.loyalty);
router.post('/:id/payment', can(P.PROCESS_PAYMENT), validate(v.pay), c.pay);
router.post('/:id/refund', can(P.PROCESS_REFUND, P.PROCESS_PAYMENT), validate(v.refund), c.refund);

module.exports = router;
