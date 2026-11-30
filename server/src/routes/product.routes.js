const { Router } = require('express')
const productController = require('../controllers/productController.js')
const { authenticate, optionalAuth } = require('../middleware/authenticate.js')
const { authorizeWorkspace, requireSubscription } = require('../middleware/requireSubscription.js')
const { productUploadMiddleware } = require('../middleware/productUpload.js')
const { validate } = require('../middleware/validate.js')
const {
  createProductBody,
  updateProductBody,
  listProductsQuery,
  productIdParam,
  stockAdjustBody,
  inventoryLogsQuery,
} = require('../validators/product.validator.js')

const router = Router()

/**
 * A lapsed seller may only unpublish their own listing.
 * Any other field, including reactivation together with isActive:false, needs a seller plan.
 */
function isUnpublishOnlyUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const keys = Object.keys(body)
  return keys.length === 1 && keys[0] === 'isActive' && body.isActive === false
}

function requireSellerSubscriptionUnlessUnpublish(req, res, next) {
  if (isUnpublishOnlyUpdate(req.body)) return next()
  return requireSubscription('SELLER')(req, res, next)
}

// Public browsing — no subscription required to view the catalogue
router.get(
  '/',
  optionalAuth,
  validate(listProductsQuery, 'query'),
  productController.list,
)

router.get(
  '/:id',
  optionalAuth,
  validate(productIdParam, 'params'),
  productController.getById,
)

// Publishing a new listing requires an active seller subscription.
router.post(
  '/',
  authenticate,
  authorizeWorkspace('SELLER'),
  requireSubscription('SELLER'),
  productUploadMiddleware,
  validate(createProductBody),
  productController.create,
)

// Unpublish stays available after expiry. Commercial edits require an active seller plan.
router.patch(
  '/:id',
  authenticate,
  authorizeWorkspace('SELLER'),
  requireSellerSubscriptionUnlessUnpublish,
  validate(productIdParam, 'params'),
  validate(updateProductBody),
  productController.update,
)

router.delete(
  '/:id',
  authenticate,
  authorizeWorkspace('SELLER'),
  validate(productIdParam, 'params'),
  productController.remove,
)

// ── Inventory management ──────────────────────────────────────────────────────

/** Manually add/remove stock (RESTOCK or ADJUSTMENT reasons only). */
router.post(
  '/:id/stock',
  authenticate,
  authorizeWorkspace('SELLER'),
  requireSubscription('SELLER'),
  validate(productIdParam, 'params'),
  validate(stockAdjustBody),
  productController.stockAdjust,
)

/** Full stock-movement history for a product (seller/admin only). */
router.get(
  '/:id/inventory-logs',
  authenticate,
  authorizeWorkspace('SELLER'),
  validate(productIdParam, 'params'),
  validate(inventoryLogsQuery, 'query'),
  productController.inventoryLogs,
)

module.exports = router
