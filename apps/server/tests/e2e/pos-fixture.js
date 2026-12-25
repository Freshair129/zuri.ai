// @req FR-299, FR-300 — one POS fixture for the phone and tablet browser specs.
// @tested tests/e2e/fr299-mobile-pos.spec.js, tests/e2e/fr300-tablet-pos.spec.js

/** A Business with one branch, one warehouse, two stocked SKUs and one empty one. */
async function createPosFixture(prisma, { extra = 0 } = {}) {
  const owner = await prisma.person.findUnique({ where: { code: 'PER-OWNER' } })
  const tag = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const tenant = await prisma.tenant.findUnique({ where: { code: 'TNT-001' } })
  const business = await prisma.business.create({ data: { code: `E2E-MPOS-${tag}`, name: `E2E Mobile POS ${tag}`, tenantId: tenant.id } })
  const scope = { tenantId: tenant.id, businessId: business.id }
  await prisma.membership.create({ data: { personId: owner.id, ...scope, role: 'OWNER', status: 'ACTIVE', domainKeysJson: JSON.stringify(['commerce', 'inventory']) } })
  await prisma.branch.create({ data: { code: `MP-BR-${tag}`, name: 'สาขาหลัก', ...scope } })
  const location = await prisma.warehouseLocation.create({ data: { code: `MP-LOC-${tag}`, ...scope, name: 'คลังหลัก', type: 'TH_FINISHED_GOODS', isVirtual: false } })
  const category = await prisma.inventoryCategory.create({ data: { code: `MP-CAT-${tag}`, ...scope, nameTh: 'หมวด POS', nameEn: 'POS' } })
  const master = await prisma.productMaster.create({ data: { code: `MP-PM-${tag}`, ...scope, categoryId: category.id, nameTh: 'สินค้า POS', nameEn: 'POS item' } })
  const sku = (code, name) => prisma.product.create({ data: { code: `${code}-${tag}`, ...scope, productMasterId: master.id, name, stockPolicy: 'TRACKED', trackingMode: 'NONE', safetyStock: 0 } })
  const yogurt = await sku('MP-A', 'โยเกิร์ตถ้วย')
  const cheese = await sku('MP-B', 'ชีสแผ่น 200 ก.')
  const milk = await sku('MP-C', 'นมสด 1 ลิตร')
  const more = []
  for (let n = 1; n <= extra; n += 1) more.push(await sku(`MP-X${n}`, `สินค้าเพิ่ม ${n}`))
  for (const product of [yogurt, cheese, ...more]) {
    await prisma.stockMovement.create({ data: { ...scope, productId: product.id, kind: 'RECEIPT', quantity: 10, targetLocationId: location.id, reason: 'E2E fixture', actorId: owner.id } })
  }
  return { business, yogurt, cheese, milk, more }
}

module.exports = { createPosFixture }
