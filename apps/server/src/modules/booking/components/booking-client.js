'use client'

// @req FR-309, FR-310 — client helpers shared by the booking screens: Bangkok
//   time, Thai messages for refusals, and a lock that stops a double submit
//   (creating a reservation twice books twice when both fit).
// @spec ADR-130
// @tested tests/unit/booking/booking-client.test.js
import { useCallback, useRef, useState } from 'react'

export const BOOKING_TIME_ZONE = 'Asia/Bangkok'

const ERROR_TEXT = {
  MODULE_DISABLED: 'โมดูลนี้ยังไม่ได้เปิดใช้',
  BRANCH_NOT_FOUND: 'ไม่พบสาขานี้',
  OUTSIDE_SERVICE_HOURS: 'อยู่นอกเวลาเปิดให้จอง',
  INTERVAL_INVALID: 'ช่วงเวลาไม่ถูกต้อง',
  RESOURCE_UNAVAILABLE: 'ที่เลือกไว้มีคนจองแล้วในช่วงเวลานี้',
  RESOURCE_BLOCKED: 'ที่เลือกไว้ปิดใช้งานในช่วงเวลานี้',
  POOL_UNAVAILABLE: 'ของเสริมไม่พอในช่วงเวลานี้',
  EXTRA_SEATS_OVER_TABLE_LIMIT: 'เก้าอี้เสริมเกินจำนวนที่โต๊ะรับได้',
  HOLDER_NODE_AND_DESCENDANT: 'เลือกโซนหรือห้องแล้ว ไม่ต้องเลือกโต๊ะข้างในซ้ำ',
  RESERVATION_CHANGED: 'รายการนี้ถูกแก้ไปแล้ว โหลดใหม่แล้วลองอีกครั้ง',
  RESERVATION_TRANSITION_REFUSED: 'เปลี่ยนสถานะแบบนี้ไม่ได้',
  RESERVATION_NOT_DUE: 'ยังไม่ถึงเวลาจอง บันทึกว่าไม่มาไม่ได้',
  RESERVATION_ENDED: 'เลยเวลาจองไปแล้ว',
  RESOURCE_CODE_TAKEN: 'รหัสนี้ใช้แล้วในสาขานี้',
  RESOURCE_PARENT_INVALID: 'ที่อยู่ของรายการนี้ไม่ถูกต้อง',
  RESOURCE_HAS_ALLOCATIONS: 'ยังมีการจองค้างอยู่ เก็บถาวรหรือย้ายไม่ได้',
  RESOURCE_HAS_CHILDREN: 'ยังมีโต๊ะหรือห้องอยู่ข้างใน',
  RESOURCE_CHANGED: 'รายการนี้ถูกแก้ไปแล้ว โหลดใหม่แล้วลองอีกครั้ง',
  BLOCK_CHANGED: 'รายการนี้ถูกแก้ไปแล้ว โหลดใหม่แล้วลองอีกครั้ง',
  TICKET_CHANGED: 'คิวนี้ถูกแก้ไปแล้ว โหลดใหม่แล้วลองอีกครั้ง',
  TICKET_TRANSITION_REFUSED: 'เปลี่ยนสถานะคิวแบบนี้ไม่ได้',
  DISPLAY_CHANGED: 'จอนี้ถูกแก้ไปแล้ว โหลดใหม่แล้วลองอีกครั้ง',
  MODULE_HAS_OPEN_WORK: 'ยังมีงานค้างอยู่ ปิดโมดูลไม่ได้',
}

export function thaiError(error) {
  const code = String(error?.message ?? error ?? '').split(':')[0]
  return ERROR_TEXT[code] ?? `ทำรายการไม่สำเร็จ (${error?.message ?? error})`
}

export function bangkokDate(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
}

export function bangkokTime(value) {
  return new Intl.DateTimeFormat('th-TH', { timeZone: BOOKING_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))
}

/** An instant for a Bangkok wall-clock date and time; Thailand has no daylight saving. */
export function bangkokInstant(date, time, addMinutes = 0) {
  return new Date(Date.parse(`${date}T${time}:00+07:00`) + addMinutes * 60_000).toISOString()
}

export const minuteToTime = (minute) => `${String(Math.floor((minute % 1440) / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
export const timeToMinute = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** A closing time at or before the opening time means the next day. */
export function serviceWindow(opens, closes) {
  const opensMinute = timeToMinute(opens)
  const closesMinute = timeToMinute(closes)
  return { opensMinute, closesMinute: closesMinute <= opensMinute ? closesMinute + 1440 : closesMinute }
}

/**
 * Runs one write at a time; a second click while one is open does nothing. The
 * work catches its own refusal and hands it to `fail`.
 */
export function useSubmit() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = useCallback(async (work) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  const fail = useCallback((failure) => setError(thaiError(failure)), [])
  return { busy, error, run, fail }
}
