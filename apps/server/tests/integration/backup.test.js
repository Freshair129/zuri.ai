import { describe, it, expect, beforeAll, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
// @req FR-075 — restore is an installation-wide operation; these cases arrange
// as the operator, and fr075-restore-authorization.test.js is where the refusal
// side is proven.
// @req FR-078 — customer import ledger, review case and decision tables must be
// included in snapshots.
import { makeOperatorViewer } from '../factories/viewer'
import { localFileEnv } from '../factories/local-file-env'
import {
  exportSnapshot,
  previewImport,
  importSnapshot,
} from '@/modules/project-manager/application/backup-service'
import { computeManifestHash, hashMessageIdList } from '@/modules/crm/chat-evidence-archive-service'
import {
  createPortfolio,
  createTenant,
  createBusiness,
  createWorkspace,
} from '../factories/scope'
import { createProject } from '@/modules/project-manager/application/project-service'
import { makeViewer } from '../factories/viewer'
import { createLocalFilesystemPort } from '@/modules/project-manager/local-files/filesystem-port'
import { decideAgentApprovalRequest } from '@/modules/agent/approval-gateway'
import { RETENTION_DEFAULT_WINDOW_DAYS } from '@/lib/validation/enums'

vi.mock('@/modules/identity/request-viewer', () => ({
  resolveRequestViewer: async (request) => {
    if (!request.__viewer) throw Object.assign(new Error('AUTH_REQUIRED'), { status: 401 })
    return request.__viewer
  },
}))

const { GET: getApprovalNotifications } = await import('@/app/api/agent/approval-notifications/route')

let owner, business, project, backupKpi, backupObservation, backupPersonId
let backupGoal, backupLeadMeasure, backupLeadMeasureValue, backupWeeklyCommitment, backupWigSession
let backupApprovalRequestId, backupApprovalDecisionId, backupApprovalNotificationId

describe('snapshot backup round trip', () => {
  beforeAll(async () => {
    const portfolio = await createPortfolio({ name: 'Backup Group', code: 'PF-BAK' })
    const tenant = await createTenant({ portfolioId: portfolio.id, name: 'Backup Tenant', code: 'TNT-BAK' })
    business = await createBusiness({ tenantId: tenant.id, name: 'Backup Business', code: 'BUS-BAK' })
    const workspace = await createWorkspace({ name: 'Backup WS', scopeType: 'BUSINESS', businessId: business.id, code: 'WS-BAK' })
    owner = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id] })
    project = await createProject({ workspaceId: workspace.id, name: 'Backup Project', code: 'PRJ-BAK' }, { viewer: owner })

    // Five models sat outside SNAPSHOT_MODELS across two shipped requirements and
    // a green suite, because no test ever created a row in one. Coverage of a
    // model's code is not coverage of its presence in the database, and only the
    // second exercises the restore path. These fixtures close that gap, and they
    // prove restore ORDER too — which the preflight check cannot.
    // @spec .brain/rca/2026-08-18-snapshot-model-list-drifted-from-the-schema.md
    const person = await prisma.person.create({ data: { code: 'PER-BAK', displayName: 'Backup Person' } })
    backupPersonId = person.id
    backupKpi = await prisma.businessKpi.create({
      data: {
        businessId: business.id,
        name: 'Backup KPI',
        perspective: 'FINANCIAL',
        unit: 'USD',
        target: 100,
        warningThreshold: 80,
        direction: 'UP',
        cadence: 'MONTHLY',
      },
    })
    backupObservation = await prisma.businessKpiObservation.create({
      data: {
        kpiId: backupKpi.id,
        value: 90,
        observedAt: new Date('2026-10-12T00:00:00.000Z'),
        actorPersonId: person.id,
        note: 'Backup fixture observation',
      },
    })
    const roadmap = await prisma.businessRoadmap.create({
      data: { businessId: business.id, code: 'ROAD-BAK', title: 'Backup roadmap' },
    })
    const horizon = await prisma.businessRoadmapHorizon.create({
      data: { roadmapId: roadmap.id, key: 'NOW', label: 'Now', position: 1 },
    })
    const goal = await prisma.businessGoal.create({
      data: { businessId: business.id, roadmapId: roadmap.id, horizonId: horizon.id, code: 'GOAL-BAK', title: 'Backup goal' },
    })
    backupGoal = goal
    await prisma.businessKeyResult.create({
      data: {
        businessId: business.id, goalId: goal.id, code: 'KR-BAK', title: 'Backup lag result',
        metric: 'renewals', unit: 'accounts', baseline: 0, target: 10, isLagMeasure: true,
      },
    })
    await prisma.businessGoal.update({ where: { id: goal.id }, data: { isWig: true } })
    backupLeadMeasure = await prisma.businessLeadMeasure.create({
      data: { businessId: business.id, goalId: goal.id, name: 'Customer interviews', unit: 'interviews', weeklyTarget: 5 },
    })
    backupLeadMeasureValue = await prisma.businessLeadMeasureValue.create({
      data: {
        leadMeasureId: backupLeadMeasure.id, weekStartAt: new Date('2026-10-11T17:00:00.000Z'),
        value: 6, actorPersonId: person.id, note: 'weekly total',
      },
    })
    backupWeeklyCommitment = await prisma.businessWeeklyCommitment.create({
      data: {
        businessId: business.id, weekStartAt: new Date('2026-10-11T17:00:00.000Z'),
        ownerPersonId: person.id, leadMeasureId: backupLeadMeasure.id, title: 'Run five interviews',
      },
    })
    backupWigSession = await prisma.businessWigSession.create({
      data: { businessId: business.id, weekStartAt: new Date('2026-10-11T17:00:00.000Z'), reportCompletedAt: new Date('2026-10-12T00:00:00.000Z') },
    })
    await prisma.projectGoal.create({ data: { projectId: project.id, goalId: goal.id } })
    await prisma.roleBinding.create({
      data: { personId: person.id, tenantId: tenant.id, businessId: business.id, roleKey: 'PRODUCT_OWNER' },
    })
    // @req FR-067 — the Workspace collaboration layer must survive a restore:
    // a membership and an invite (digest only — the raw token is never in the
    // database, so it is never in a snapshot either).
    await prisma.workspaceMembership.create({
      data: { portfolioId: portfolio.id, personId: person.id, role: 'OWNER', status: 'ACTIVE' },
    })
    await prisma.accessInvite.create({
      data: {
        scopeType: 'PORTFOLIO',
        portfolioId: portfolio.id,
        invitedByPersonId: person.id,
        role: 'MEMBER',
        status: 'PENDING',
        tokenHash: 'd'.repeat(64),
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    })
    // The eight integration models had no row in this file either, and three of
    // them were asserted only with toBeInstanceOf(Array) — which passes on the
    // empty array a table shows when nothing ever wrote to it. That is the exact
    // assertion the RCA above was written about, left in place by the change that
    // cited it. The whole FR-081 chain is built here so the assertions below can
    // count rows, and so the restore exercises provider → connection → run →
    // raw record → dead letter in order.
    const provider = await prisma.integrationProvider.create({
      data: { code: 'PRV-BAK', name: 'Backup provider' },
    })
    const connection = await prisma.integrationConnection.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        providerId: provider.id,
        name: 'Backup connection',
        purpose: 'PHASE1_LINE_LLM',
        role: 'PRIMARY',
        status: 'ACTIVE',
      },
    })
    await prisma.integrationCredential.create({
      data: { connectionId: connection.id, secretRef: 'supabase-vault:00000000-0000-4000-8000-00000000bak0' },
    })
    const run = await prisma.ingestionRun.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        connectionId: connection.id,
        lane: 'CUSTOMER',
        resourceType: 'WEBHOOK_EVENT',
      },
    })
    const rawRecord = await prisma.rawExternalRecord.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        connectionId: connection.id,
        ingestionRunId: run.id,
        provider: 'PRV-BAK',
        lane: 'CUSTOMER',
        entityType: 'message',
        externalId: 'EXT-BAK-001',
        sourceType: 'WEBHOOK',
        schemaVersion: 'backup.test.v1',
        payloadJson: '{"kind":"backup-fixture"}',
        payloadHash: 'b'.repeat(64),
        idempotencyKey: 'c'.repeat(64),
        receivedAt: new Date('2026-08-18T00:00:00Z'),
      },
    })
    await prisma.syncCursor.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        connectionId: connection.id,
        resourceType: 'WEBHOOK_EVENT',
        strategy: 'WATERMARK',
        cursorValue: 'BAK-CURSOR-1',
      },
    })
    await prisma.externalEntityRef.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        connectionId: connection.id,
        provider: 'PRV-BAK',
        entityType: 'message',
        externalId: 'EXT-BAK-001',
      },
    })
    await prisma.deadLetterRecord.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        connectionId: connection.id,
        ingestionRunId: run.id,
        rawRecordId: rawRecord.id,
        lane: 'CUSTOMER',
        entityType: 'message',
        externalId: 'EXT-BAK-001',
        failureStage: 'TRANSLATE',
        failureOwner: 'INTEGRATION',
        errorCode: 'BACKUP_FIXTURE',
        errorMessage: 'Preserved so the restore has a dead letter to carry.',
      },
    })
    await prisma.marketObservation.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        rawRecordId: rawRecord.id,
        connectionId: connection.id,
        provider: 'PRV-BAK',
        sourceEntityType: 'message',
        externalId: 'EXT-BAK-001',
        sourcePayloadHash: rawRecord.payloadHash,
        lineageKey: 'backup-market-observation-lineage',
        sourceUri: 'https://example.invalid/backup-fixture',
        translationSchemaVersion: 'market-observation.v1',
        observationType: 'EXTERNAL_OFFER',
        candidateJson: JSON.stringify({ title: 'Backup fixture' }),
        resolutionStatus: 'UNRESOLVED',
        observedAt: new Date('2026-08-18T00:00:00Z'),
        translatedAt: new Date('2026-08-18T00:01:00Z'),
      },
    })

    const customer = await prisma.customer.create({
      data: {
        code: 'CUS-BAK-IMPORT',
        tenantId: tenant.id,
        businessId: business.id,
        personId: person.id,
        displayName: 'Backup imported customer',
      },
    })
    const batch = await prisma.customerImportBatch.create({
      data: {
        contractId: 'CDC-BAK',
        missionId: 'MIS-BAK',
        versionId: 'VER-BAK',
        tenantId: tenant.id,
        businessId: business.id,
        sourceRef: 'BACKUP_TEST',
        snapshotSha256: 'a'.repeat(64),
        sourceRowCount: 1,
        publishRowCount: 1,
        heldRowCount: 0,
        status: 'APPLIED',
        approvedByPersonId: person.id,
      },
    })
    const provenance = await prisma.customerImportProvenance.create({
      data: {
        batchId: batch.id,
        sourceSystem: 'BACKUP_TEST',
        sourceTable: 'customer',
        sourceRecordKey: 'C-BAK-001',
        sourceRow: 1,
        sourceSha256: 'b'.repeat(64),
        snapshotSha256: 'a'.repeat(64),
        idempotencyKey: 'BACKUP_TEST|customer|C-BAK-001|' + 'a'.repeat(64),
        resolutionStatus: 'NEW_CANDIDATE',
        matchMethod: 'NONE',
        disposition: 'PUBLISH',
        personId: person.id,
        customerId: customer.id,
      },
    })
    const reviewCase = await prisma.customerImportReviewCase.create({
      data: {
        batchId: batch.id,
        tenantId: tenant.id,
        businessId: business.id,
        reasonCode: 'DUPLICATE_NORMALIZED_NAME',
        groupFingerprint: 'c'.repeat(64),
        itemCount: 1,
        evidenceSummaryJson: JSON.stringify({ normalizedNameMatch: true }),
        items: { connect: { id: provenance.id } },
      },
    })
    await prisma.customerImportReviewDecision.create({
      data: {
        reviewCaseId: reviewCase.id,
        provenanceId: provenance.id,
        action: 'DEFER',
        decidedByPersonId: person.id,
      },
    })

    // @req FR-174, FR-176, FR-177, FR-180 — the ADR-074 rows, written here for
    // the same reason the eight integration models were: a model listed in
    // SNAPSHOT_MODELS and never created by any fixture proves nothing about the
    // restore path, and restore ORDER (location before the ledger, work orders
    // after the products and recipes they name) is the half preflight cannot check.
    const inventoryCategory = await prisma.inventoryCategory.create({
      data: { code: 'CAT-BAK', tenantId: tenant.id, businessId: business.id, nameTh: 'สำรองข้อมูล', nameEn: 'Backup' },
    })
    const productMaster = await prisma.productMaster.create({
      data: { code: 'PM-BAK', tenantId: tenant.id, businessId: business.id, categoryId: inventoryCategory.id, nameTh: 'สินค้า', nameEn: 'Product' },
    })
    const backupProduct = await prisma.product.create({
      data: { code: 'SKU-BAK', tenantId: tenant.id, businessId: business.id, productMasterId: productMaster.id, name: 'Backup SKU' },
    })
    const backupSet = await prisma.product.create({
      data: { code: 'SET-BAK-1-P01', tenantId: tenant.id, businessId: business.id, productMasterId: productMaster.id, name: 'Backup set', itemKind: 'FINISHED_SET' },
    })
    const backupRecipe = await prisma.productRecipe.create({
      data: {
        code: 'RCP-BAK', tenantId: tenant.id, businessId: business.id, productId: backupSet.id,
        name: 'Backup recipe', batchSize: 1, yieldQty: 1, scrapAllowanceFactor: 0.02,
        lines: { create: [{ componentProductId: backupProduct.id, qty: 1 }] },
      },
    })
    const backupLocation = await prisma.warehouseLocation.create({
      data: { code: 'LOC-BAK', tenantId: tenant.id, businessId: business.id, name: 'คลังสำรอง', type: 'TH_CENTRAL_RAW' },
    })
    await prisma.stockMovement.create({
      data: {
        tenantId: tenant.id, businessId: business.id, productId: backupProduct.id,
        kind: 'RECEIPT', quantity: 10, targetLocationId: backupLocation.id, costSatang: 11346,
      },
    })
    await prisma.customizationWorkOrder.create({
      data: {
        code: 'CWO-BAK-001', tenantId: tenant.id, businessId: business.id,
        rawProductId: backupProduct.id, technique: 'LASER_ENGRAVING', plannedQty: 10,
        sourceLocationId: backupLocation.id,
      },
    })
    await prisma.kittingWorkOrder.create({
      data: {
        code: 'KWO-BAK-001', tenantId: tenant.id, businessId: business.id,
        recipeId: backupRecipe.id, finishedProductId: backupSet.id, plannedQty: 5,
        sourceLocationId: backupLocation.id, plannedLinesJson: JSON.stringify([{ componentProductId: backupProduct.id, qtyPerBatch: 1, batchSize: 1, fixed: false, netQty: 5, grossQty: 6 }]),
      },
    })
    await prisma.stockReservation.create({
      data: {
        code: 'RSV-BAK-001', tenantId: tenant.id, businessId: business.id, productId: backupProduct.id,
        purpose: 'QUOTE', quantity: 3, expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    })

    // @req FR-245 — CustomerArchiveKey and ArchiveManifest joined SNAPSHOT_MODELS
    // after shipping excluded (see backup-service.js's SNAPSHOT_MODELS comment
    // for why): a randomly generated archive key has no re-entry path, so
    // excluding it would let a routine restore silently and permanently destroy
    // access to retained dispute evidence. Fixture values are opaque strings —
    // this proves the round trip, not the crypto (that is
    // crm-chat-evidence-archive-crypto.test.js's job).
    await prisma.customerArchiveKey.create({
      data: { tenantId: tenant.id, customerId: customer.id, kekId: 'v0', wrappedDek: 'bak.wrapped.dek' },
    })
    const backupManifest = {
      tenantId: tenant.id, runId: 'RUN-BAK-001', filePath: `${tenant.id}/2026/RUN-BAK-001.zca`,
      fileSha256: 'd'.repeat(64), messageCount: 1, messageIdListHash: 'e'.repeat(64), previousManifestHash: null,
    }
    await prisma.archiveManifest.create({ data: { ...backupManifest, manifestHash: computeManifestHash(backupManifest) } })

    // @req FR-026 — approval outcomes are portable only when the request and
    // recorded vote restore before the notification that references both.
    const requester = await prisma.person.create({
      data: { code: `PER-BAK-APP-${randomUUID()}`, displayName: 'Backup approval requester' },
    })
    const requesterIdentity = await prisma.externalIdentity.create({
      data: {
        tenantId: tenant.id,
        personId: requester.id,
        provider: 'LINE',
        providerSubject: `backup-approval-${randomUUID()}`,
      },
    })
    const approvalRequest = await prisma.agentApprovalRequest.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        requesterPersonId: requester.id,
        requesterExternalIdentityId: requesterIdentity.id,
        actionName: 'CUSTOMER_UPDATE',
        tier: 1,
        quorum: 1,
        targetKind: 'CUSTOMER',
        targetVersion: 'v1',
        inputDigest: 'f'.repeat(64),
        status: 'APPROVED',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    })
    const approvalDecision = await prisma.agentApprovalDecision.create({
      data: {
        requestId: approvalRequest.id,
        tenantId: tenant.id,
        businessId: business.id,
        personId: backupPersonId,
        decision: 'APPROVE',
      },
    })
    const approvalNotification = await prisma.agentApprovalNotification.create({
      data: {
        tenantId: tenant.id,
        businessId: business.id,
        recipientPersonId: requester.id,
        approvalRequestId: approvalRequest.id,
        decisionId: approvalDecision.id,
        notificationType: 'REQUESTER_OUTCOME',
        decision: 'APPROVE',
        approvalStatus: 'APPROVED',
      },
    })
    backupApprovalRequestId = approvalRequest.id
    backupApprovalDecisionId = approvalDecision.id
    backupApprovalNotificationId = approvalNotification.id

  })

  it('includes Mission drafts and evidence in the recovery census and refuses a missing draft table', async () => {
    const snapshot = await exportSnapshot()
    expect(snapshot.agentMissionEvidenceRecovery).toEqual({
      schemaVersion: 'agent-mission-evidence-recovery.v2',
      requiredTables: ['agentMissionDraft', 'agentMissionEvidence'],
    })
    expect(snapshot.tables.agentMissionDraft).toEqual([])
    expect(snapshot.tables.agentMissionEvidence).toEqual([])

    const missingDraftTable = structuredClone(snapshot)
    delete missingDraftTable.tables.agentMissionDraft
    const preview = await previewImport(missingDraftTable, { nested: true, viewer: makeOperatorViewer() })
    expect(preview.valid).toBe(false)
    expect(preview.agentMissionEvidenceRecovery.status).toBe('UNAVAILABLE')
    expect(preview.agentMissionEvidenceRecovery.errors.join(' ')).toContain('agentMissionDraft')
  })

  it('export includes schema version, timestamp and table counts', async () => {
    const snapshot = await exportSnapshot()
    expect(snapshot.schemaVersion).toBe('1.0')
    expect(snapshot.exportedAt).toBeTruthy()
    expect(snapshot.tables.project.length).toBeGreaterThan(0)
    expect(snapshot.tables.portfolio.length).toBeGreaterThan(0)
    // @req FR-081 — a snapshot that omits a table restores an installation missing it.
    expect(snapshot.tables.integrationProvider.length).toBeGreaterThan(0)
    expect(snapshot.tables.integrationConnection.length).toBeGreaterThan(0)
    expect(snapshot.tables.integrationCredential.length).toBeGreaterThan(0)
    expect(snapshot.tables.ingestionRun.length).toBeGreaterThan(0)
    expect(snapshot.tables.rawExternalRecord.length).toBeGreaterThan(0)
    expect(snapshot.tables.syncCursor.length).toBeGreaterThan(0)
    expect(snapshot.tables.externalEntityRef.length).toBeGreaterThan(0)
    expect(snapshot.tables.deadLetterRecord.length).toBeGreaterThan(0)
    expect(snapshot.tables.marketObservation.length).toBeGreaterThan(0)
    // Populated, not merely present: an empty array is what a table looks like
    // when nothing ever wrote to it, which is how the gap hid for two releases.
    expect(snapshot.tables.businessRoadmap.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessRoadmapHorizon.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessGoal.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessKpi.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessKpiObservation.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessLeadMeasure.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessLeadMeasureValue.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessWeeklyCommitment.length).toBeGreaterThan(0)
    expect(snapshot.tables.businessWigSession.length).toBeGreaterThan(0)
    expect(snapshot.tables.projectGoal.length).toBeGreaterThan(0)
    expect(snapshot.tables.roleBinding.length).toBeGreaterThan(0)
    expect(snapshot.tables.customerImportBatch.length).toBeGreaterThan(0)
    expect(snapshot.tables.customerImportProvenance.length).toBeGreaterThan(0)
    expect(snapshot.tables.customerImportReviewCase.length).toBeGreaterThan(0)
    expect(snapshot.tables.customerImportReviewDecision.length).toBeGreaterThan(0)
    // @req FR-174, FR-176, FR-177, FR-180 — populated, not merely present.
    expect(snapshot.tables.warehouseLocation.length).toBeGreaterThan(0)
    expect(snapshot.tables.customizationWorkOrder.length).toBeGreaterThan(0)
    expect(snapshot.tables.kittingWorkOrder.length).toBeGreaterThan(0)
    expect(snapshot.tables.stockReservation.length).toBeGreaterThan(0)
    // @req FR-067 — populated, not merely present (the RCA discipline above).
    expect(snapshot.tables.workspaceMembership.length).toBeGreaterThan(0)
    expect(snapshot.tables.accessInvite.length).toBeGreaterThan(0)
  })

  it('rejects invalid snapshot on preview', async () => {
    const preview = await previewImport({ schemaVersion: '9.9', tables: {} }, { viewer: makeOperatorViewer() })
    expect(preview.valid).toBe(false)
  })

  it('import without confirm only previews (no writes)', async () => {
    const snapshot = await exportSnapshot()
    const before = await prisma.project.count()
    const result = await importSnapshot(snapshot, { confirm: false, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(false)
    expect(result.needsConfirmation).toBe(true)
    expect(result.wouldReplace).toBe(true)
    expect(await prisma.project.count()).toBe(before)
  })

  // @req FR-284 — a portable POSIX remount restores included managed bytes.
  // @spec SDD-113
  it.skipIf(process.platform === 'win32')('restores included managed binary content to a POSIX remount', async () => {
    const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zuri-backup-posix-'))
    const env = localFileEnv(fixtureRoot)
    const sourceRoot = path.join(fixtureRoot, 'source')
    const restoreRoot = path.join(fixtureRoot, 'restored')
    const sourceDeviceKey = `backup-source-${randomUUID()}`
    const restoreDeviceKey = `backup-restore-${randomUUID()}`
    const content = Buffer.from([0, 255, 1, 65, 0, 128])
    let assetId
    try {
      await fs.mkdir(path.join(sourceRoot, 'Documents'), { recursive: true })
      await fs.writeFile(path.join(sourceRoot, 'Documents', 'fixture.bin'), content)
      await prisma.localWorkspaceMount.create({
        data: { tenantId: business.tenantId, businessId: business.id, deviceKey: sourceDeviceKey, rootPath: sourceRoot },
      })
      const asset = await prisma.fileAsset.create({ data: {
        code: `FIL-BACKUP-${randomUUID()}`, tenantId: business.tenantId, businessId: business.id,
        projectId: project.id, storageKind: 'LOCAL_FILE', relativePath: 'Documents/fixture.bin',
        name: 'fixture.bin', mime: 'application/octet-stream', size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'), status: 'ACTIVE',
      } })
      assetId = asset.id

      const snapshot = await exportSnapshot({ includeBinaryContent: true, env })
      expect(snapshot.fileContentManifest).toContainEqual(expect.objectContaining({
        fileId: asset.id, contentIncluded: true, contentBase64: content.toString('base64'),
      }))
      const result = await importSnapshot(snapshot, {
        confirm: true,
        remounts: [{ businessId: business.id, deviceKey: restoreDeviceKey, rootPath: restoreRoot }],
        viewer: makeOperatorViewer(),
        env,
      })
      expect(result.restored).toBe(true)
      expect(result.unresolvedContentFileIds).not.toContain(asset.id)
      expect(await fs.readFile(path.join(restoreRoot, 'Documents', 'fixture.bin'))).toEqual(content)
      expect(await prisma.fileAsset.findUnique({ where: { id: asset.id } })).toMatchObject({ status: 'ACTIVE' })
      expect(await prisma.localWorkspaceMount.findUnique({ where: { businessId_deviceKey: { businessId: business.id, deviceKey: restoreDeviceKey } } }))
        .toMatchObject({ rootPath: restoreRoot })
    } finally {
      if (assetId) await prisma.fileAsset.deleteMany({ where: { id: assetId } })
      await prisma.localWorkspaceMount.deleteMany({ where: { businessId: business.id, deviceKey: { in: [sourceDeviceKey, restoreDeviceKey] } } })
      if (path.resolve(fixtureRoot).startsWith(path.resolve(os.tmpdir()))) await fs.rm(fixtureRoot, { recursive: true, force: true })
    }
  })

  // @req FR-284 — failed content promotion stays unresolved after metadata commits.
  // @spec SDD-113
  it('reports committed metadata and marks content missing when promotion crosses devices', async () => {
    const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zuri-backup-exdev-'))
    const env = localFileEnv(fixtureRoot)
    const sourceRoot = path.join(fixtureRoot, 'source')
    const restoreRoot = path.join(fixtureRoot, 'restored')
    const sourceDeviceKey = `backup-exdev-source-${randomUUID()}`
    const restoreDeviceKey = `backup-exdev-restore-${randomUUID()}`
    const relativePath = 'Documents/failure.bin'
    const content = Buffer.from([0, 255, 3, 65, 0, 128])
    let assetId
    const realFilesystemPort = createLocalFilesystemPort({ env })
    const crossDeviceError = Object.assign(new Error('cross-device rename'), { code: 'EXDEV' })
    const filesystemPort = {
      ...realFilesystemPort,
      stageWrite: vi.fn((args) => realFilesystemPort.stageWrite(args)),
      promote: vi.fn((args) => args.relativePath === relativePath
        ? Promise.reject(crossDeviceError)
        : realFilesystemPort.promote(args)),
      cleanupStaged: vi.fn((args) => realFilesystemPort.cleanupStaged(args)),
      copy: vi.fn(),
    }
    try {
      await fs.mkdir(path.join(sourceRoot, 'Documents'), { recursive: true })
      await fs.writeFile(path.join(sourceRoot, relativePath), content)
      await prisma.localWorkspaceMount.create({
        data: { tenantId: business.tenantId, businessId: business.id, deviceKey: sourceDeviceKey, rootPath: sourceRoot },
      })
      const asset = await prisma.fileAsset.create({ data: {
        code: `FIL-BACKUP-${randomUUID()}`, tenantId: business.tenantId, businessId: business.id,
        projectId: project.id, storageKind: 'LOCAL_FILE', relativePath,
        name: 'failure.bin', mime: 'application/octet-stream', size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'), status: 'ACTIVE',
      } })
      assetId = asset.id

      const snapshot = await exportSnapshot({ includeBinaryContent: true, env })
      expect(snapshot.fileContentManifest).toContainEqual(expect.objectContaining({
        fileId: asset.id, contentIncluded: true, contentBase64: content.toString('base64'),
      }))
      const result = await importSnapshot(snapshot, {
        confirm: true,
        remounts: [{ businessId: business.id, deviceKey: restoreDeviceKey, rootPath: restoreRoot }],
        viewer: makeOperatorViewer(),
        env,
        filesystemPort,
      })

      expect(result.restored).toBe(true)
      expect(result.unresolvedContentFileIds).toContain(asset.id)
      expect(await prisma.fileAsset.findUnique({ where: { id: asset.id } }))
        .toMatchObject({ name: 'failure.bin', status: 'MISSING' })
      const failedPromotions = filesystemPort.promote.mock.calls
        .filter(([args]) => args.relativePath === relativePath)
      expect(failedPromotions).toHaveLength(1)
      const failedStage = filesystemPort.stageWrite.mock.calls
        .find(([args]) => args.stagingName === failedPromotions[0][0].stagingName)?.[0]
      expect(failedStage).toMatchObject({ mountRoot: restoreRoot, stagingRoot: path.join(restoreRoot, '.zuri', 'temp') })
      expect(filesystemPort.cleanupStaged).toHaveBeenCalledWith({
        mountRoot: restoreRoot,
        stagingRoot: path.join(restoreRoot, '.zuri', 'temp'),
        stagingName: failedPromotions[0][0].stagingName,
      })
      expect(filesystemPort.cleanupStaged).toHaveBeenCalledTimes(1)
      expect(filesystemPort.copy).not.toHaveBeenCalled()
    } finally {
      if (assetId) await prisma.fileAsset.deleteMany({ where: { id: assetId } })
      await prisma.localWorkspaceMount.deleteMany({ where: { businessId: business.id, deviceKey: { in: [sourceDeviceKey, restoreDeviceKey] } } })
      if (path.resolve(fixtureRoot).startsWith(path.resolve(os.tmpdir()))) await fs.rm(fixtureRoot, { recursive: true, force: true })
    }
  })

  // @req FR-045, FR-284 — restore preserves quarantine while reporting content gaps.
  // @spec SEC-007, SDD-113
  it.each([
    ['included bytes', true, false],
    ['absent bytes', false, true],
  ])('preserves quarantined FileAsset state with %s', async (_caseName, includeBinaryContent, contentIsUnresolved) => {
    const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zuri-backup-quarantine-'))
    const env = localFileEnv(fixtureRoot)
    const sourceRoot = path.join(fixtureRoot, 'source')
    const restoreRoot = path.join(fixtureRoot, 'restored')
    const sourceDeviceKey = `backup-quarantine-source-${randomUUID()}`
    const restoreDeviceKey = `backup-quarantine-restore-${randomUUID()}`
    const filename = `quarantined-${randomUUID()}.bin`
    const relativePath = `Documents/${filename}`
    const content = Buffer.from([0, 255, 2, 65, 0, 128])
    let assetId
    try {
      await fs.mkdir(sourceRoot, { recursive: true })
      if (includeBinaryContent) {
        await fs.mkdir(path.join(sourceRoot, 'Documents'), { recursive: true })
        await fs.writeFile(path.join(sourceRoot, 'Documents', filename), content)
      }
      await prisma.localWorkspaceMount.create({
        data: { tenantId: business.tenantId, businessId: business.id, deviceKey: sourceDeviceKey, rootPath: sourceRoot },
      })
      const asset = await prisma.fileAsset.create({ data: {
        code: `FIL-BACKUP-${randomUUID()}`, tenantId: business.tenantId, businessId: business.id,
        projectId: project.id, storageKind: 'LOCAL_FILE', relativePath,
        name: filename, mime: 'application/octet-stream', size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'), status: 'QUARANTINED', version: 7,
      } })
      assetId = asset.id
      const fileLink = await prisma.fileLink.create({ data: {
        fileId: asset.id, entityType: 'PROJECT', entityId: project.id, relationType: 'ATTACHMENT',
      } })

      const snapshot = await exportSnapshot({ includeBinaryContent, env })
      expect(snapshot.fileContentManifest).toContainEqual(expect.objectContaining({
        fileId: asset.id,
        contentIncluded: includeBinaryContent,
        ...(includeBinaryContent ? { contentBase64: content.toString('base64') } : {}),
      }))
      const result = await importSnapshot(snapshot, {
        confirm: true,
        remounts: [{ businessId: business.id, deviceKey: restoreDeviceKey, rootPath: restoreRoot }],
        viewer: makeOperatorViewer(),
        env,
      })

      expect(result.restored).toBe(true)
      expect(result.unresolvedContentFileIds.includes(asset.id)).toBe(contentIsUnresolved)
      if (includeBinaryContent) {
        expect(await fs.readFile(path.join(restoreRoot, 'Documents', filename))).toEqual(content)
      }
      const restoredAsset = await prisma.fileAsset.findUnique({ where: { id: asset.id }, include: { links: true } })
      expect(restoredAsset).toMatchObject({
        status: 'QUARANTINED', version: 7, sha256: asset.sha256, relativePath,
        businessId: business.id, projectId: project.id,
      })
      expect(restoredAsset.links).toContainEqual(expect.objectContaining({
        id: fileLink.id, fileId: asset.id, entityType: 'PROJECT', entityId: project.id, relationType: 'ATTACHMENT',
      }))
    } finally {
      if (assetId) await prisma.fileAsset.deleteMany({ where: { id: assetId } })
      await prisma.localWorkspaceMount.deleteMany({ where: { businessId: business.id, deviceKey: { in: [sourceDeviceKey, restoreDeviceKey] } } })
      if (path.resolve(fixtureRoot).startsWith(path.resolve(os.tmpdir()))) await fs.rm(fixtureRoot, { recursive: true, force: true })
    }
  })

  it('rejects ambiguous and drive-relative remount roots before restore writes', async () => {
    const snapshot = await exportSnapshot()
    const projectCount = await prisma.project.count()
    for (const rootPath of ['\\root', 'C:relative']) {
      await expect(importSnapshot(snapshot, {
        confirm: true,
        remounts: [{ businessId: business.id, deviceKey: `invalid-${randomUUID()}`, rootPath }],
        viewer: makeOperatorViewer(),
      })).rejects.toThrow(/absolute Windows or POSIX rootPath/)
    }
    expect(await prisma.project.count()).toBe(projectCount)
  })

  it('round trip: export → mutate → confirm import → data restored', async () => {
    const snapshot = await exportSnapshot()
    const projectCountAtExport = snapshot.tables.project.length

    // Mutate: add an extra project after the snapshot.
    const ws = await prisma.workspace.findUnique({ where: { code: 'WS-BAK' } })
    await createProject({ workspaceId: ws.id, name: 'Post-snapshot project', code: 'PRJ-BAK-EXTRA' }, { viewer: owner })
    expect(await prisma.project.count()).toBe(projectCountAtExport + 1)

    // Counted before, because this database is shared with every other test in
    // the file and more than one of them restores.
    const operatorUseBefore = await prisma.auditEvent.count({
      where: { entityType: 'OPERATOR_ACTION', action: 'BACKUP_RESTORE' },
    })

    // Restore with confirmation.
    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)
    expect(await prisma.project.count()).toBe(projectCountAtExport)
    expect(await prisma.project.findUnique({ where: { code: 'PRJ-BAK-EXTRA' } })).toBeNull()
    expect(await prisma.project.findUnique({ where: { code: 'PRJ-BAK' } })).toBeTruthy()

    // Audit trail survives restore (snapshot contains audit events + RESTORED is recorded post-restore).
    const restoredAudit = await prisma.auditEvent.findFirst({ where: { action: 'RESTORED' } })
    expect(restoredAudit).toBeTruthy()

    // @req FR-197 — and so does the record that operator power was used. Written
    // before the transaction, it was deleted by the wipe it was recording: the
    // most powerful operation in the product erased its own evidence (SEC-027).
    const operatorUseAfter = await prisma.auditEvent.count({
      where: { entityType: 'OPERATOR_ACTION', action: 'BACKUP_RESTORE' },
    })
    expect(operatorUseAfter).toBe(operatorUseBefore + 1)
  })

  it('round trip carries the roadmap, goal and role-binding graph, in restorable order', async () => {
    const snapshot = await exportSnapshot()

    // Mutate all five, in ways a restore must undo: two additions and one removal.
    const goal = await prisma.businessGoal.findUnique({ where: { code: 'GOAL-BAK' } })
    await prisma.projectGoal.deleteMany({ where: { goalId: goal.id } })
    await prisma.businessGoal.create({
      data: { businessId: business.id, code: 'GOAL-BAK-EXTRA', title: 'Post-snapshot goal' },
    })
    await prisma.roleBinding.updateMany({ where: { roleKey: 'PRODUCT_OWNER' }, data: { status: 'REVOKED' } })

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)

    // The child edge comes back, which is only possible if its parents were
    // restored first — the ordering assertion the preflight check cannot make.
    const restoredGoal = await prisma.businessGoal.findUnique({ where: { code: 'GOAL-BAK' } })
    expect(restoredGoal).toBeTruthy()
    expect(restoredGoal.roadmapId).toBeTruthy()
    expect(restoredGoal.horizonId).toBeTruthy()
    expect(await prisma.projectGoal.count({ where: { goalId: restoredGoal.id } })).toBe(1)
    expect(await prisma.businessGoal.findUnique({ where: { code: 'GOAL-BAK-EXTRA' } })).toBeNull()

    const binding = await prisma.roleBinding.findFirst({ where: { roleKey: 'PRODUCT_OWNER' } })
    expect(binding.status).toBe('ACTIVE')
  })

  it('round trip carries a Business KPI and its Person-linked observation in restorable order', async () => {
    const snapshot = await exportSnapshot()
    expect(snapshot.tables.businessKpi.find((row) => row.id === backupKpi.id)).toBeTruthy()
    expect(snapshot.tables.businessKpiObservation.find((row) => row.id === backupObservation.id)).toBeTruthy()

    await prisma.businessKpiObservation.delete({ where: { id: backupObservation.id } })
    await prisma.businessKpi.delete({ where: { id: backupKpi.id } })
    expect(await prisma.businessKpi.findUnique({ where: { id: backupKpi.id } })).toBeNull()

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)

    const restoredKpi = await prisma.businessKpi.findUnique({ where: { id: backupKpi.id } })
    const restoredObservation = await prisma.businessKpiObservation.findUnique({ where: { id: backupObservation.id } })
    expect(restoredKpi).toMatchObject({ businessId: business.id, name: 'Backup KPI', version: 1 })
    expect(restoredObservation).toMatchObject({ kpiId: backupKpi.id, actorPersonId: backupPersonId, note: 'Backup fixture observation' })
  })

  it('round trip restores approval notifications after their request and recorded vote', async () => {
    const snapshot = await exportSnapshot()
    const notification = snapshot.tables.agentApprovalNotification.find((row) => row.id === backupApprovalNotificationId)
    expect(snapshot.tables.agentApprovalRequest.find((row) => row.id === backupApprovalRequestId)).toBeTruthy()
    expect(snapshot.tables.agentApprovalDecision.find((row) => row.id === backupApprovalDecisionId)).toBeTruthy()
    expect(notification).toMatchObject({
      approvalRequestId: backupApprovalRequestId,
      decisionId: backupApprovalDecisionId,
      notificationType: 'REQUESTER_OUTCOME',
      decision: 'APPROVE',
      approvalStatus: 'APPROVED',
    })

    await prisma.agentApprovalNotification.delete({ where: { id: backupApprovalNotificationId } })
    await prisma.agentApprovalDecision.delete({ where: { id: backupApprovalDecisionId } })
    await prisma.agentApprovalRequest.delete({ where: { id: backupApprovalRequestId } })
    expect(await prisma.agentApprovalNotification.findUnique({ where: { id: backupApprovalNotificationId } })).toBeNull()

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)
    const restored = await prisma.agentApprovalNotification.findUnique({
      where: { id: backupApprovalNotificationId },
      include: { approvalRequest: true, decisionRecord: true },
    })
    expect(restored).toMatchObject({
      approvalRequestId: backupApprovalRequestId,
      decisionId: backupApprovalDecisionId,
      notificationType: 'REQUESTER_OUTCOME',
      decision: 'APPROVE',
      approvalStatus: 'APPROVED',
      approvalRequest: { id: backupApprovalRequestId, status: 'RESTORE_INVALIDATED' },
      decisionRecord: { id: backupApprovalDecisionId, decision: 'APPROVE' },
    })
  })

  it('keeps a restored pending owner notice historical and prevents a further vote', async () => {
    // Create this pending fixture here, after the earlier snapshot restore
    // cases have run. Restore invalidates pending approvals by design, so a
    // beforeAll fixture would no longer be pending when this snapshot begins.
    const pendingSuffix = randomUUID().slice(0, 12).toUpperCase()
    const pendingRequester = await prisma.person.create({
      data: { code: `PER-BAK-PEND-R-${pendingSuffix}`, displayName: 'Pending approval requester' },
    })
    const pendingRequesterIdentity = await prisma.externalIdentity.create({
      data: {
        tenantId: business.tenantId,
        personId: pendingRequester.id,
        provider: 'LINE',
        providerSubject: `backup-pending-approval-${pendingSuffix}`,
      },
    })
    const pendingOwners = []
    for (const [index, displayName] of ['Pending approval voter', 'Pending approval next owner'].entries()) {
      const person = await prisma.person.create({
        data: { code: `PER-BAK-PEND-O${index}-${pendingSuffix}`, displayName },
      })
      await prisma.membership.create({
        data: {
          personId: person.id,
          tenantId: business.tenantId,
          businessId: business.id,
          scopeType: 'BUSINESS',
          role: 'OWNER',
          status: 'ACTIVE',
        },
      })
      pendingOwners.push(person)
    }
    const pendingRequest = await prisma.agentApprovalRequest.create({
      data: {
        tenantId: business.tenantId,
        businessId: business.id,
        requesterPersonId: pendingRequester.id,
        requesterExternalIdentityId: pendingRequesterIdentity.id,
        actionName: 'CUSTOMER_UPDATE',
        tier: 2,
        quorum: 2,
        targetKind: 'CUSTOMER',
        targetVersion: 'v1',
        inputDigest: 'a'.repeat(64),
        status: 'PENDING',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    })
    const pendingDecision = await prisma.agentApprovalDecision.create({
      data: {
        requestId: pendingRequest.id,
        tenantId: business.tenantId,
        businessId: business.id,
        personId: pendingOwners[0].id,
        decision: 'APPROVE',
      },
    })
    const pendingNotification = await prisma.agentApprovalNotification.create({
      data: {
        tenantId: business.tenantId,
        businessId: business.id,
        recipientPersonId: pendingOwners[1].id,
        approvalRequestId: pendingRequest.id,
        decisionId: pendingDecision.id,
        notificationType: 'OWNER_NEXT_ACTION',
        decision: 'APPROVE',
        approvalStatus: 'PENDING',
      },
    })
    const pendingRequestId = pendingRequest.id
    const pendingDecisionId = pendingDecision.id
    const pendingNotificationId = pendingNotification.id
    const pendingRecipientPersonId = pendingOwners[1].id

    const snapshot = await exportSnapshot()
    const notification = snapshot.tables.agentApprovalNotification.find((row) => row.id === pendingNotificationId)
    expect(snapshot.tables.agentApprovalRequest.find((row) => row.id === pendingRequestId)).toMatchObject({ status: 'PENDING' })
    expect(snapshot.tables.agentApprovalDecision.find((row) => row.id === pendingDecisionId)).toMatchObject({ decision: 'APPROVE' })
    expect(notification).toMatchObject({
      approvalRequestId: pendingRequestId,
      decisionId: pendingDecisionId,
      notificationType: 'OWNER_NEXT_ACTION',
      decision: 'APPROVE',
      approvalStatus: 'PENDING',
    })

    await prisma.agentApprovalNotification.delete({ where: { id: pendingNotificationId } })
    await prisma.agentApprovalDecision.delete({ where: { id: pendingDecisionId } })
    await prisma.agentApprovalRequest.delete({ where: { id: pendingRequestId } })

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)
    const restored = await prisma.agentApprovalNotification.findUnique({
      where: { id: pendingNotificationId },
      include: { approvalRequest: true, decisionRecord: true },
    })
    expect(restored).toMatchObject({
      approvalRequestId: pendingRequestId,
      decisionId: pendingDecisionId,
      notificationType: 'OWNER_NEXT_ACTION',
      decision: 'APPROVE',
      approvalStatus: 'PENDING',
      approvalRequest: { id: pendingRequestId, status: 'RESTORE_INVALIDATED' },
      decisionRecord: { id: pendingDecisionId, decision: 'APPROVE' },
    })

    const inboxRequest = new Request('http://local/api/agent/approval-notifications')
    inboxRequest.__viewer = { principal: { id: pendingRecipientPersonId } }
    const inboxResponse = await getApprovalNotifications(inboxRequest)
    expect(inboxResponse.status).toBe(200)
    const inbox = await inboxResponse.json()
    const inboxNotice = inbox.notifications.find(({ id }) => id === pendingNotificationId)
    expect(inboxNotice).toMatchObject({
      notificationType: 'OWNER_NEXT_ACTION',
      approvalStatus: 'PENDING',
      currentRequestStatus: 'RESTORE_INVALIDATED',
      actionable: false,
    })

    await expect(decideAgentApprovalRequest(prisma, {
      requestId: pendingRequestId,
      personId: pendingRecipientPersonId,
      decision: 'APPROVE',
    })).rejects.toThrow('AGENT_APPROVAL_REQUEST_NOT_OPEN')
    expect(await prisma.agentApprovalDecision.count({ where: { requestId: pendingRequestId } })).toBe(1)
    expect((await prisma.agentApprovalRequest.findUnique({ where: { id: pendingRequestId } })).status)
      .toBe('RESTORE_INVALIDATED')
  })

  it('round trip carries the WIG lead measure, value, commitment and session graph', async () => {
    const snapshot = await exportSnapshot()
    expect(snapshot.tables.businessLeadMeasure.find((row) => row.id === backupLeadMeasure.id)).toBeTruthy()
    expect(snapshot.tables.businessLeadMeasureValue.find((row) => row.id === backupLeadMeasureValue.id)).toBeTruthy()
    expect(snapshot.tables.businessWeeklyCommitment.find((row) => row.id === backupWeeklyCommitment.id)).toBeTruthy()
    expect(snapshot.tables.businessWigSession.find((row) => row.id === backupWigSession.id)).toBeTruthy()

    await prisma.businessWeeklyCommitment.delete({ where: { id: backupWeeklyCommitment.id } })
    await prisma.businessLeadMeasureValue.delete({ where: { id: backupLeadMeasureValue.id } })
    await prisma.businessWigSession.delete({ where: { id: backupWigSession.id } })
    await prisma.businessLeadMeasure.delete({ where: { id: backupLeadMeasure.id } })

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)
    expect(await prisma.businessLeadMeasure.findUnique({ where: { id: backupLeadMeasure.id } })).toMatchObject({ goalId: backupGoal.id, businessId: business.id })
    expect(await prisma.businessLeadMeasureValue.findUnique({ where: { id: backupLeadMeasureValue.id } })).toMatchObject({ leadMeasureId: backupLeadMeasure.id, actorPersonId: backupPersonId })
    expect(await prisma.businessWeeklyCommitment.findUnique({ where: { id: backupWeeklyCommitment.id } })).toMatchObject({ leadMeasureId: backupLeadMeasure.id, ownerPersonId: backupPersonId })
    expect(await prisma.businessWigSession.findUnique({ where: { id: backupWigSession.id } })).toMatchObject({ businessId: business.id })
  })

  it('round trip carries the customer import batch and provenance edge, in restorable order', async () => {
    const snapshot = await exportSnapshot()
    const batch = snapshot.tables.customerImportBatch.find((row) => row.contractId === 'CDC-BAK')
    const provenance = snapshot.tables.customerImportProvenance.find((row) => row.sourceRecordKey === 'C-BAK-001')
    const reviewCase = snapshot.tables.customerImportReviewCase.find((row) => row.batchId === batch.id)
    const reviewDecision = snapshot.tables.customerImportReviewDecision.find((row) => row.provenanceId === provenance.id)
    const customer = snapshot.tables.customer.find((row) => row.code === 'CUS-BAK-IMPORT')
    expect(batch).toBeTruthy()
    expect(provenance).toBeTruthy()
    expect(reviewCase).toBeTruthy()
    expect(reviewDecision).toBeTruthy()
    expect(customer).toBeTruthy()

    // Mutate both ledger tables before restoring the snapshot.
    await prisma.customerImportReviewDecision.delete({ where: { id: reviewDecision.id } })
    await prisma.customerImportProvenance.delete({ where: { id: provenance.id } })
    await prisma.customerImportBatch.update({ where: { id: batch.id }, data: { status: 'ROLLED_BACK' } })
    expect(await prisma.customerImportProvenance.findUnique({ where: { id: provenance.id } })).toBeNull()
    expect((await prisma.customerImportBatch.findUnique({ where: { id: batch.id } })).status).toBe('ROLLED_BACK')

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)

    const restoredBatch = await prisma.customerImportBatch.findUnique({ where: { id: batch.id } })
    const restoredProvenance = await prisma.customerImportProvenance.findUnique({ where: { id: provenance.id } })
    const restoredReviewCase = await prisma.customerImportReviewCase.findUnique({ where: { id: reviewCase.id } })
    const restoredReviewDecision = await prisma.customerImportReviewDecision.findUnique({ where: { id: reviewDecision.id } })
    expect(restoredBatch.status).toBe('APPLIED')
    expect(restoredProvenance.batchId).toBe(restoredBatch.id)
    expect(restoredProvenance.customerId).toBe(customer.id)
    expect(restoredProvenance.personId).toBe(customer.personId)
    expect(restoredReviewCase.batchId).toBe(restoredBatch.id)
    expect(restoredReviewCase.itemCount).toBe(1)
    expect(restoredReviewDecision.reviewCaseId).toBe(restoredReviewCase.id)
    expect(restoredReviewDecision.provenanceId).toBe(restoredProvenance.id)
  })

  it('round trip carries the chat evidence archive key and manifest — a restore must not strand retained dispute evidence', async () => {
    const snapshot = await exportSnapshot()
    const keyRow = snapshot.tables.customerArchiveKey.find((row) => row.wrappedDek === 'bak.wrapped.dek')
    const manifestRow = snapshot.tables.archiveManifest.find((row) => row.runId === 'RUN-BAK-001')
    expect(keyRow).toBeTruthy()
    expect(manifestRow).toBeTruthy()

    // Delete both before restoring — the exact loss a routine restore would
    // otherwise cause silently, since neither row can be re-minted: the data
    // key is random with no re-entry path, and the manifest is the only index
    // chat-evidence-retrieval-service.js has onto the archive files on disk.
    await prisma.customerArchiveKey.delete({ where: { id: keyRow.id } })
    await prisma.archiveManifest.delete({ where: { id: manifestRow.id } })
    expect(await prisma.customerArchiveKey.findUnique({ where: { id: keyRow.id } })).toBeNull()
    expect(await prisma.archiveManifest.findUnique({ where: { id: manifestRow.id } })).toBeNull()

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(result.restored).toBe(true)

    const restoredKey = await prisma.customerArchiveKey.findUnique({ where: { id: keyRow.id } })
    const restoredManifest = await prisma.archiveManifest.findUnique({ where: { id: manifestRow.id } })
    expect(restoredKey.wrappedDek).toBe('bak.wrapped.dek')
    expect(restoredKey.customerId).toBe(keyRow.customerId)
    expect(restoredManifest.fileSha256).toBe(manifestRow.fileSha256)
    expect(restoredManifest.manifestHash).toBe(manifestRow.manifestHash)
  })

  it('refuses missing, partial and malformed protected arrays before any restore write', async () => {
    const snapshot = await exportSnapshot()
    const missingArchive = structuredClone(snapshot)
    delete missingArchive.tables.customerArchiveKey
    delete missingArchive.tables.archiveManifest
    // @req FR-022 — legalHoldArchiveKey is part of the archive family (ADR-093 1.2.0).
    delete missingArchive.tables.legalHoldArchiveKey
    const missingPreview = await previewImport(missingArchive, { viewer: makeOperatorViewer() })
    expect(missingPreview.valid).toBe(false)
    expect(missingPreview.errors.join(' ')).toMatch(/archive recovery is unavailable/i)

    const partialArchive = structuredClone(snapshot)
    delete partialArchive.tables.customerArchiveKey
    const partialPreview = await previewImport(partialArchive, { viewer: makeOperatorViewer() })
    expect(partialPreview.valid).toBe(false)
    expect(partialPreview.errors.join(' ')).toMatch(/partial archive family/i)

    const malformedRollup = structuredClone(snapshot)
    malformedRollup.tables.usageEventRollup = { count: 1 }
    const malformedPreview = await previewImport(malformedRollup, { viewer: makeOperatorViewer() })
    expect(malformedPreview.valid).toBe(false)
    expect(malformedPreview.errors.join(' ')).toMatch(/usageEventRollup must be an array/i)

    const rollup = await prisma.usageEventRollup.create({
      data: { date: new Date('2026-01-01T00:00:00.000Z'), kind: 'PAGE_VIEW', target: '/backup-safety', count: 4 },
    })
    try {
      const missingRollup = structuredClone(snapshot)
      delete missingRollup.tables.usageEventRollup
      const liveRollupPreview = await previewImport(missingRollup, { viewer: makeOperatorViewer() })
      expect(liveRollupPreview.valid).toBe(false)
      expect(liveRollupPreview.errors.join(' ')).toMatch(/rollup recovery is unavailable/i)
      expect(await prisma.usageEventRollup.findUnique({ where: { id: rollup.id } })).toBeTruthy()
    } finally {
      await prisma.usageEventRollup.delete({ where: { id: rollup.id } })
    }
  })

  it('rejects an invalid archive predecessor and restores a format-4 retirement row after its parent', async () => {
    const snapshot = await exportSnapshot()
    const parent = snapshot.tables.archiveManifest.find((row) => row.runId === 'RUN-BAK-001')
    expect(parent).toBeTruthy()
    const invalid = structuredClone(snapshot)
    invalid.tables.archiveManifest[0] = { ...invalid.tables.archiveManifest[0], previousManifestId: 'missing-predecessor' }
    const beforeProjects = await prisma.project.count()
    const invalidResult = await importSnapshot(invalid, { confirm: true, viewer: makeOperatorViewer() })
    expect(invalidResult.restored).toBe(false)
    expect(invalidResult.errors.join(' ')).toMatch(/missing predecessor/i)
    expect(await prisma.project.count()).toBe(beforeProjects)

    const child = {
      id: `${parent.id}-retirement`, tenantId: parent.tenantId, runId: 'RUN-BAK-RETIREMENT',
      filePath: parent.filePath.replace('RUN-BAK-001', 'RUN-BAK-RETIREMENT').replace(/\.zca$/, '.zcr'), fileSha256: 'c'.repeat(64),
      messageCount: 0, messageIdListHash: hashMessageIdList([]), previousManifestId: parent.id,
      previousManifestHash: parent.manifestHash, createdAt: new Date(new Date(parent.createdAt).getTime() + 1000),
    }
    child.manifestHash = computeManifestHash(child)
    const reordered = structuredClone(snapshot)
    reordered.tables.archiveManifest = [child, parent]
    const restored = await importSnapshot(reordered, { confirm: true, viewer: makeOperatorViewer() })
    expect(restored.restored).toBe(true)
    const rows = await prisma.archiveManifest.findMany({ where: { tenantId: parent.tenantId }, orderBy: { createdAt: 'asc' } })
    expect(rows.map((row) => row.id)).toEqual([parent.id, child.id])
    expect(rows[1]).toMatchObject({ filePath: expect.stringMatching(/\.zcr$/), messageCount: 0, messageIdListHash: hashMessageIdList([]) })
  })

  it('rechecks an unavailable archive family inside the restore transaction when a row appears after preview', async () => {
    const snapshot = await exportSnapshot()
    const customer = snapshot.tables.customer[0]
    expect(customer).toBeTruthy()
    delete snapshot.tables.customerArchiveKey
    delete snapshot.tables.archiveManifest
    delete snapshot.tables.legalHoldArchiveKey
    await prisma.customerArchiveKey.deleteMany()
    await prisma.archiveManifest.deleteMany()
    await prisma.legalHoldArchiveKey.deleteMany()
    expect(await prisma.customerArchiveKey.count()).toBe(0)

    const restoredAuditBefore = await prisma.auditEvent.count({ where: { action: 'RESTORED' } })
    const operatorAuditBefore = await prisma.auditEvent.count({ where: { entityType: 'OPERATOR_ACTION', action: 'BACKUP_RESTORE' } })
    const originalTransaction = prisma.$transaction.bind(prisma)
    let injected = false
    const guardedDb = new Proxy(prisma, {
      get(target, property, receiver) {
        if (property !== '$transaction') return Reflect.get(target, property, receiver)
        return async (callback, options) => {
          if (!injected) {
            await prisma.customerArchiveKey.create({ data: { tenantId: customer.tenantId, customerId: `${customer.id}-toctou`, kekId: 'toctou', wrappedDek: 'toctou' } })
            injected = true
          }
          return originalTransaction(callback, options)
        }
      },
    })

    const result = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer(), db: guardedDb })
    expect(result.restored).toBe(false)
    expect(result.errors.join(' ')).toMatch(/archive recovery became unavailable/i)
    expect(await prisma.customerArchiveKey.findUnique({ where: { customerId: `${customer.id}-toctou` } })).toBeTruthy()
    expect(await prisma.auditEvent.count({ where: { action: 'RESTORED' } })).toBe(restoredAuditBefore)
    expect(await prisma.auditEvent.count({ where: { entityType: 'OPERATOR_ACTION', action: 'BACKUP_RESTORE' } })).toBe(operatorAuditBefore)
    await prisma.customerArchiveKey.deleteMany()
  })

  it('refuses invalid retention overrides before replacement and restores a valid override', async () => {
    const dataClass = 'RAW_LINE_PAYLOAD'
    const where = { tenantId_dataClass: { tenantId: business.tenantId, dataClass } }
    await prisma.tenantRetentionOverride.upsert({
      where,
      create: { tenantId: business.tenantId, dataClass, windowDays: 30 },
      update: { windowDays: 30 },
    })
    const snapshot = await exportSnapshot()
    const rowIndex = snapshot.tables.tenantRetentionOverride.findIndex(row =>
      row.tenantId === business.tenantId && row.dataClass === dataClass)
    expect(rowIndex).toBeGreaterThanOrEqual(0)
    const projectCount = await prisma.project.count()
    const invalidRows = [
      { windowDays: 0 },
      { windowDays: -1 },
      { windowDays: 1.5 },
      { dataClass: 'UNKNOWN_RETENTION_CLASS', windowDays: 1 },
      { windowDays: RETENTION_DEFAULT_WINDOW_DAYS[dataClass] + 1 },
    ]

    for (const invalidFields of invalidRows) {
      const invalid = structuredClone(snapshot)
      invalid.tables.tenantRetentionOverride[rowIndex] = {
        ...invalid.tables.tenantRetentionOverride[rowIndex], ...invalidFields,
      }
      const result = await importSnapshot(invalid, { confirm: true, viewer: makeOperatorViewer() })
      expect(result).toMatchObject({ restored: false, valid: false, errorCode: 'BACKUP_RETENTION_OVERRIDE_INVALID' })
      expect(await prisma.project.count()).toBe(projectCount)
      expect(await prisma.project.findUnique({ where: { id: project.id } })).toBeTruthy()
      expect((await prisma.tenantRetentionOverride.findUnique({ where })).windowDays).toBe(30)
    }

    await prisma.tenantRetentionOverride.update({ where, data: { windowDays: 5 } })
    const restored = await importSnapshot(snapshot, { confirm: true, viewer: makeOperatorViewer() })
    expect(restored.restored).toBe(true)
    expect((await prisma.tenantRetentionOverride.findUnique({ where })).windowDays).toBe(30)
  })
})
