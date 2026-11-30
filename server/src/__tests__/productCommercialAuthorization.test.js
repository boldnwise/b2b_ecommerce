'use strict'

jest.mock('../config/database')
jest.mock('../utils/audit')

const { agent, cookieFor, makeToken, makeSeller, makeProduct, IDS } = require('./helpers')
const { prisma } = require('../config/database')

const SELLER = makeSeller()
const sellerToken = makeToken({ id: SELLER.id, email: SELLER.email, role: 'SELLER' })
const PRODUCT = makeProduct({ sellerId: SELLER.id, trackInventory: true, stockQty: 4, reservedQty: 0 })

function mockActiveSellerPlan() {
  prisma.subscription.findFirst.mockResolvedValue({ id: 'sub-seller-active' })
}

beforeEach(() => {
  jest.clearAllMocks()
  prisma.$transaction.mockImplementation(async (fn) => fn(prisma))
  prisma.user.findUnique.mockResolvedValue({ ...SELLER, isActive: true })
})

describe('PATCH /api/products/:id commercial fields', () => {
  test('expired seller can unpublish their own listing', async () => {
    prisma.subscription.findFirst.mockResolvedValue(null)
    prisma.product.findUnique.mockResolvedValue(PRODUCT)
    prisma.product.update.mockResolvedValue({ ...PRODUCT, isActive: false, price: { toString: () => '1000.00' } })

    const res = await agent
      .patch(`/api/products/${IDS.PRODUCT}`)
      .set(cookieFor(sellerToken))
      .send({ isActive: false })

    expect(res.status).toBe(200)
    expect(prisma.subscription.findFirst).not.toHaveBeenCalled()
    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { isActive: false },
      }),
    )
  })

  test('expired seller cannot change price', async () => {
    prisma.subscription.findFirst.mockResolvedValue(null)

    const res = await agent
      .patch(`/api/products/${IDS.PRODUCT}`)
      .set(cookieFor(sellerToken))
      .send({ price: 250 })

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED')
    expect(prisma.product.update).not.toHaveBeenCalled()
  })

  test('expired seller cannot hide a commercial change behind unpublish', async () => {
    prisma.subscription.findFirst.mockResolvedValue(null)

    const res = await agent
      .patch(`/api/products/${IDS.PRODUCT}`)
      .set(cookieFor(sellerToken))
      .send({ isActive: false, price: 250, moq: 5, currency: 'USD', sku: 'NEW-SKU', stockQty: 9 })

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED')
    expect(prisma.product.update).not.toHaveBeenCalled()
  })

  test('expired seller cannot reactivate a listing', async () => {
    prisma.subscription.findFirst.mockResolvedValue(null)

    const res = await agent
      .patch(`/api/products/${IDS.PRODUCT}`)
      .set(cookieFor(sellerToken))
      .send({ isActive: true })

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED')
    expect(prisma.product.update).not.toHaveBeenCalled()
  })

  test('active seller can change commercial fields', async () => {
    mockActiveSellerPlan()
    prisma.product.findUnique.mockResolvedValue(PRODUCT)
    prisma.product.update.mockResolvedValue({ ...PRODUCT, price: { toString: () => '250.00' } })

    const res = await agent
      .patch(`/api/products/${IDS.PRODUCT}`)
      .set(cookieFor(sellerToken))
      .send({ price: 250, moq: 2, currency: 'INR', sku: 'PROD-002' })

    expect(res.status).toBe(200)
    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sku: 'PROD-002',
          moq: 2,
          currency: 'INR',
        }),
      }),
    )
  })
})

describe('POST /api/products/:id/stock', () => {
  test('expired seller cannot adjust stock', async () => {
    prisma.subscription.findFirst.mockResolvedValue(null)

    const res = await agent
      .post(`/api/products/${IDS.PRODUCT}/stock`)
      .set(cookieFor(sellerToken))
      .send({ delta: 1, reason: 'RESTOCK' })

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED')
    expect(prisma.product.findUnique).not.toHaveBeenCalled()
  })

  test('active seller can adjust stock on their own product', async () => {
    mockActiveSellerPlan()
    prisma.product.findUnique.mockResolvedValue(PRODUCT)
    prisma.inventoryLog.create.mockResolvedValue({ id: 'log-1' })
    prisma.product.update.mockResolvedValue({
      id: PRODUCT.id,
      stockQty: 5,
      reservedQty: 0,
      trackInventory: true,
    })

    const res = await agent
      .post(`/api/products/${IDS.PRODUCT}/stock`)
      .set(cookieFor(sellerToken))
      .send({ delta: 1, reason: 'RESTOCK' })

    expect(res.status).toBe(200)
    expect(res.body.data.stockQty).toBe(5)
    expect(prisma.inventoryLog.create).toHaveBeenCalled()
  })
})
