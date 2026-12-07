// Presentation-only Thai labels for knowledge admission / run / corpus statuses.
// Stored and API values stay as-is (QUEUED, RUNNING, ...); only the displayed
// text is mapped. Unknown values fall back to the raw value.
export const KNOWLEDGE_STATUS_LABELS_TH = Object.freeze({
  QUEUED: 'รอประมวลผล',
  RUNNING: 'กำลังประมวลผล',
  PUBLISHED: 'เผยแพร่แล้ว',
  FAILED: 'ล้มเหลว',
  SUPERSEDED: 'ถูกแทนที่ด้วยรุ่นใหม่',
  WITHDRAWN: 'ถอนออกแล้ว',
  SUCCEEDED: 'สำเร็จ',
  PARTIAL: 'สำเร็จบางส่วน',
  ROLLED_BACK: 'ย้อนกลับแล้ว',
  CANCELLED: 'ยกเลิกแล้ว',
  HISTORICAL: 'รุ่นเก่า',
  ACTIVE: 'ใช้งานอยู่',
  STALE: 'ข้อมูลเก่า',
})

// Managed-file storage kinds and asset states (display only; stored values unchanged).
export const FILE_STORAGE_KIND_LABELS_TH = Object.freeze({
  LOCAL_FILE: 'ไฟล์ในเครื่อง',
  MANAGED_BLOB: 'ไฟล์ที่ระบบเก็บให้',
  EXTERNAL_URL: 'ลิงก์ภายนอก',
})
export const FILE_ASSET_STATE_LABELS_TH = Object.freeze({
  ACTIVE: 'ใช้งานอยู่',
  MISSING: 'ไม่พบไฟล์',
  QUARANTINED: 'กักกันไว้',
})
export const fileStorageKindLabelTh = (kind) => FILE_STORAGE_KIND_LABELS_TH[kind] || String(kind ?? '')
export const fileAssetStateLabelTh = (state) => FILE_ASSET_STATE_LABELS_TH[state] || String(state ?? '')

export const knowledgeStatusLabelTh = (status) => KNOWLEDGE_STATUS_LABELS_TH[status] || String(status ?? '').replace(/_/g, ' ')
