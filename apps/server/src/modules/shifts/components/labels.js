// @req FR-315 — Thai wording of the live statuses, labels and refusals. Status
//   codes stay English in data and code.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
export const TERM_LABELS = { REGULAR: 'ประจำ', PART_TIME: 'พาร์ตไทม์', TEMPORARY: 'ชั่วคราว' }
export const PUNCH_LABELS = { IN: 'เข้างาน', BREAK_START: 'เริ่มพัก', BREAK_END: 'กลับจากพัก', OUT: 'ออกงาน' }
export const UNUSUAL_LABELS = {
  MISSING_CLOCK_OUT: 'ไม่ได้ลงเวลาออก',
  NO_PUNCH: 'ไม่มีบันทึกเข้างาน',
  EARLY_CLOCK_IN: 'ลงเวลาเข้าก่อนกะมากกว่าที่กำหนด',
  CORRECTED: 'มีการแก้เวลา',
}

export function durationText(minutes) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours ? `${hours} ชม.${rest ? ` ${rest} นาที` : ''}` : `${rest} นาที`
}

const STATUS = {
  OPEN: () => ['ยังไม่มีคน', 'WARNING'],
  UPCOMING: (s) => [`เริ่มในอีก ${durationText(s.minutes)}`, 'NEUTRAL'],
  NOT_STARTED: () => ['ยังไม่เริ่มงาน', 'NEUTRAL'],
  DUE: () => ['ถึงเวลาแล้ว ยังไม่ลงเวลา', 'WARNING'],
  NOT_ARRIVED: (s) => [`ยังไม่มา ${durationText(s.minutes)}`, 'BAD'],
  MISSING: () => ['ยังไม่มีบันทึกเข้างาน', 'BAD'],
  WORKING: (s) => [s.minutes == null ? 'กำลังทำงาน' : `กำลังทำงาน เหลือ ${durationText(s.minutes)}`, 'GOOD'],
  ENDING_SOON: (s) => [`ใกล้หมดกะ เหลือ ${durationText(s.minutes)}`, 'WARNING'],
  ON_BREAK: (s) => [s.minutes == null ? 'พักอยู่' : `พักอยู่ ${durationText(s.minutes)}`, 'NEUTRAL'],
  BREAK_OVER: (s) => [`พักเกินเวลา ${durationText(s.minutes)}`, 'WARNING'],
  OVERDUE_OUT: (s) => [`เลยเวลาเลิก ${durationText(s.minutes)} ยังไม่ออก`, 'WARNING'],
  DONE: () => ['ออกงานแล้ว', 'NEUTRAL'],
}

export const ATTENTION_CODES = ['DUE', 'NOT_ARRIVED', 'BREAK_OVER', 'OVERDUE_OUT']

export function statusText(status) {
  const [text, tone] = STATUS[status.code]?.(status) ?? [status.code, 'NEUTRAL']
  return { text, tone }
}

const REFUSALS = {
  MODULE_DISABLED: 'ธุรกิจนี้ยังไม่ได้เปิดใช้ระบบกะพนักงาน',
  SHIFT_OVERLAP: 'มีกะเวลาซ้อนกันของคนเดียวกัน จึงยังเผยแพร่หรือบันทึกไม่ได้',
  EMPLOYMENT_NOT_ACTIVE: 'บุคคลนี้ไม่ได้เป็นพนักงานที่ทำงานอยู่',
  COVERS_PERSON_INVALID: 'ผู้ที่ถูกมาแทนไม่ถูกต้อง',
  BREAK_TOO_LONG: 'เวลาพักยาวกว่ากะ',
  SHIFT_CHANGED: 'กะนี้ถูกแก้ไปแล้ว กรุณาโหลดใหม่',
  SHIFT_HAS_PUNCHES: 'กะนี้มีบันทึกเวลาแล้ว จึงยกเลิกหรือเปลี่ยนคนไม่ได้',
  SHIFT_NOT_PUNCHABLE: 'ลงเวลาได้เฉพาะกะที่เผยแพร่และมีคนแล้ว',
  OWN_TIME: 'บันทึกเวลาของตนเองไม่ได้ ให้เจ้าของธุรกิจบันทึกให้',
  PUNCH_TIME_INVALID: 'เวลานี้อยู่ในอนาคตหรือห่างจากกะเกินไป',
  PUNCH_SEQUENCE: 'ลำดับการลงเวลาไม่ถูกต้อง เช่น ยังไม่ได้เข้างาน หรือเข้างานซ้ำ',
  PUNCH_ALREADY_CORRECTED: 'รายการนี้ถูกแก้ไปแล้ว',
  NAME_TAKEN: 'มีชื่อนี้อยู่แล้ว',
  SAME_WEEK: 'เลือกสัปดาห์ปลายทางให้ต่างจากต้นทาง',
}

export function refusalText(message) {
  const code = Object.keys(REFUSALS).find((key) => String(message).startsWith(key))
  return code ? REFUSALS[code] : String(message)
}

export const thaiDate = (date, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('th-TH', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
