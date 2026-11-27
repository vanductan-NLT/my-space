import { strToU8, strFromU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { exportBackup, importBackup, parseBackup } from 'myspace/lib/db'
import { HEADERS, parseSessions, parseSets, parseWeights, photoCells, sessionCells, setCells, weightCells, type Cell } from 'sotap/lib/sheetsPlan'
import { compressImage } from 'sotap/lib/imageCompress'
import type { AppData, Changes } from 'sotap/lib/types'
import { flushAll } from '../cloud/mirror'
import { getAssets } from '../cloud/runtime'
import { applyChanges as sotapApply, ASSET_PREFIX, getAll as sotapAll } from '../sotap/cloud-store'
import { kvDump, kvSet, TF_PREFIX } from '../tanflow/cloud-kv'
import { readConfig, saveConfig, type SpaceConfig } from '../myspace/space-store'
import { getDb } from '../cloud/runtime'

// Sao lưu và chuyển dữ liệu: một file .zip chứa cả ba app, mở được bằng bất kỳ trình giải nén nào.
//   my-space-backup.json        định dạng sao lưu gốc của My Space (nhập được cả vào bản web cũ)
//   tanflow.json                các khoá focusflow-* của TanFlow
//   so-tap-tan/data.json        toàn bộ số liệu tập
//   so-tap-tan/*.csv            cùng cột với Google Sheet cũ (Weights, Sessions, Sets, Photos)
//   so-tap-tan/photos/<ngày>.jpg
// Nhập lại: chọn file .zip này ở tài khoản Claude mới. Cũng nhập được file sao lưu My Space cũ,
// dữ liệu TanFlow cũ (dán JSON), các tab Google Sheet tải về dạng CSV, và ảnh đặt tên theo ngày.

export { SOTAP_RELOAD_EVENT } from '../sotap/cloud-store'
import { SOTAP_RELOAD_EVENT } from '../sotap/cloud-store'

// ---------- CSV ----------
const csvCell = (c: Cell) => {
  const s = c === null || c === undefined ? '' : String(c)
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
const toCsv = (header: readonly string[], rows: Cell[][]) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter(r => r.some(c => c.trim() !== ''))
}

/** Ngày dạng 20/10/2026 (Google Sheet tiếng Việt) -> 2026-10-20. Giữ nguyên nếu đã là YYYY-MM-DD. */
function normDateCell(s: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim())
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s
}

// ---------- xuất ----------
export type ExportProgress = (msg: string) => void

export async function buildBackupZip(withPhotos: boolean, progress: ExportProgress = () => {}): Promise<{ blob: Blob; summary: string }> {
  await flushAll()
  const files: Zippable = {}
  progress('My Space')
  const ms = await exportBackup()
  files['my-space-backup.json'] = strToU8(JSON.stringify(ms))
  progress('TanFlow')
  const tf = kvDump()
  files['tanflow.json'] = strToU8(JSON.stringify({ format: 'tanflow-backup', version: 1, exportedAt: new Date().toISOString(), keys: tf }, null, 1))
  progress('Không gian, Việc')
  files['my-space-launcher.json'] = strToU8(JSON.stringify({ format: 'my-space-launcher', version: 1, config: readConfig() }, null, 1))
  let taskCount = 0
  try {
    const db = await getDb()
    if (db) {
      const [tasks, days] = await Promise.all([db.collection('tasks').limit(1000).get(), db.collection('days').limit(1000).get()])
      const list = tasks.docs.map(d => ({ id: d.id, ...d.data() }))
      taskCount = list.length
      files['tasks.json'] = strToU8(JSON.stringify({ format: 'tasks-backup', version: 1, tasks: list, days: days.docs.map(d => ({ id: d.id, ...d.data() })) }, null, 1))
    }
  } catch {
    /* không đọc được danh sách việc: bỏ qua */
  }
  progress('Sổ tập Tân')
  let st: AppData = { weights: [], sessions: [], sets: [], photos: [] }
  let stNote = ''
  try {
    st = await sotapAll(true)
  } catch {
    stNote = ' (chưa tải được số liệu tập từ cloud)'
  }
  files['so-tap-tan/data.json'] = strToU8(JSON.stringify({ format: 'so-tap-tan-backup', version: 1, exportedAt: new Date().toISOString(), data: st }))
  files['so-tap-tan/Weights.csv'] = strToU8(toCsv(HEADERS.Weights, st.weights.map(weightCells)))
  files['so-tap-tan/Sessions.csv'] = strToU8(toCsv(HEADERS.Sessions, st.sessions.map(sessionCells)))
  files['so-tap-tan/Sets.csv'] = strToU8(toCsv(HEADERS.Sets, st.sets.map(setCells)))
  files['so-tap-tan/Photos.csv'] = strToU8(toCsv(HEADERS.Photos, st.photos.map(photoCells)))
  let photos = 0
  if (withPhotos) {
    for (const p of st.photos) {
      if (!p.url.startsWith(ASSET_PREFIX)) continue
      progress(`Ảnh ${photos + 1}/${st.photos.length}`)
      try {
        const res = await fetch(p.url)
        if (!res.ok) continue
        files[`so-tap-tan/photos/${p.date}.jpg`] = [new Uint8Array(await res.arrayBuffer()), { level: 0 }]
        photos++
      } catch {
        /* ảnh không tải được: bỏ qua */
      }
    }
  }
  files['DOC-TRUOC.txt'] = strToU8(
    [
      'Bản sao lưu My Space (gồm Viết, Vẽ, TanFlow, Sổ tập Tân).',
      `Tạo lúc ${new Date().toLocaleString('vi-VN')}.`,
      '',
      'Chuyển sang tài khoản Claude khác: mở artifact My Space ở tài khoản mới,',
      'vào Cài đặt > Dữ liệu và sao lưu > Nhập dữ liệu, rồi chọn nguyên file .zip này.',
      '',
      'my-space-backup.json  trang viết, thư mục, bảng vẽ, trang HTML nhúng',
      'tanflow.json          công việc, cài đặt Pomodoro, nhắc nhở của TanFlow',
      'tasks.json            danh sách Việc và tiến độ từng ngày',
      'my-space-launcher.json  các ô và nhóm trong Không gian',
      'so-tap-tan/           số liệu tập (data.json và CSV cùng cột với Google Sheet cũ), ảnh tiến độ',
    ].join('\r\n'),
  )
  const zipped = zipSync(files, { level: 6 })
  const summary =
    `${ms.documents.length} trang, ${ms.boards.length} bảng vẽ, ${taskCount} việc, ${Object.keys(tf).length} mục TanFlow, ` +
    `${st.weights.length} lần cân, ${st.sessions.length} buổi tập, ${st.sets.length} hiệp, ${photos} ảnh${stNote}`
  return { blob: new Blob([zipped], { type: 'application/zip' }), summary }
}

// ---------- nhập ----------
type Entry = { name: string; bytes: Uint8Array }

const DATE_IN_NAME = /(\d{4}-\d{2}-\d{2})/
const IMAGE = /\.(jpe?g|png|webp|heic|heif|gif)$/i

export type ImportReport = { lines: string[]; reloadMySpace: boolean; reloadSotap: boolean }

async function entriesOf(file: File): Promise<Entry[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (/\.zip$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    const files = unzipSync(bytes)
    return Object.entries(files)
      .filter(([name]) => !name.endsWith('/') && !name.startsWith('__MACOSX'))
      .map(([name, b]) => ({ name, bytes: b }))
  }
  return [{ name: file.name, bytes }]
}

async function uploadPhoto(date: string, name: string, bytes: Uint8Array): Promise<string> {
  const assets = await getAssets()
  if (!assets) throw new Error('Chỉ chủ artifact mới tải ảnh lên được.')
  const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg'
  let blob: Blob = new Blob([bytes], { type })
  // Ảnh lớn (chụp thẳng từ điện thoại) thì nén như khi chụp trong app.
  if (blob.size > 900_000 || /\.(heic|heif)$/i.test(name)) blob = await compressImage(new File([blob], name, { type }))
  const res = await assets.upload(blob, { type: blob.type || 'image/jpeg' })
  void date
  return `${ASSET_PREFIX}${res.id}`
}

/** Kết quả của /api/data trên web cũ, hoặc "data" trong bản sao lưu của artifact. */
function isSotapPayload(v: unknown): boolean {
  const d = (v as { data?: Record<string, unknown> } | null)?.data
  return !!d && typeof d === 'object' && Array.isArray(d.sessions) && Array.isArray(d.sets) && Array.isArray(d.weights)
}

/** Nhập một loạt file (và/hoặc đoạn JSON dán vào). Không xoá gì đang có: chỉ thêm hoặc cập nhật. */
export async function importAll(files: File[], pasted: string, progress: (msg: string) => void = () => {}): Promise<ImportReport> {
  const report: ImportReport = { lines: [], reloadMySpace: false, reloadSotap: false }
  const entries: Entry[] = []
  for (const f of files) entries.push(...(await entriesOf(f)))
  if (pasted.trim()) entries.push({ name: 'dan-vao.json', bytes: strToU8(pasted.trim()) })

  const st: Required<Pick<Changes, 'weights' | 'sessions' | 'sets' | 'photos'>> = { weights: [], sessions: [], sets: [], photos: [] }
  const photoFiles: Entry[] = []

  for (const e of entries) {
    const base = e.name.split('/').pop() ?? e.name
    try {
      if (IMAGE.test(base)) {
        if (DATE_IN_NAME.test(base)) photoFiles.push(e)
        else report.lines.push(`Bỏ qua ảnh ${base}: tên file không có ngày (cần dạng 2026-10-20.jpg).`)
        continue
      }
      if (/\.csv$/i.test(base)) {
        const rows = parseCsv(strFromU8(e.bytes))
        if (!rows.length) continue
        const header = rows[0].map(h => h.trim())
        const body = rows.slice(1).map(r => [normDateCell(r[0] ?? ''), ...r.slice(1)])
        if (header.includes('exerciseId')) {
          const sets = parseSets(body)
          st.sets.push(...sets)
          report.lines.push(`${base}: ${sets.length} hiệp tập.`)
        } else if (header.includes('type') && header.includes('overrides')) {
          const sessions = parseSessions(body)
          st.sessions.push(...sessions)
          report.lines.push(`${base}: ${sessions.length} buổi tập.`)
        } else if (header.includes('kg') && header[0] === 'date' && header.length <= 3) {
          const weights = parseWeights(body)
          st.weights.push(...weights)
          report.lines.push(`${base}: ${weights.length} lần cân.`)
        } else if (header.includes('url')) {
          report.lines.push(`${base}: bỏ qua (ảnh cũ nằm ở Vercel, hãy nhập chính các file ảnh).`)
        } else report.lines.push(`${base}: không nhận ra bảng này.`)
        continue
      }
      if (/\.txt$/i.test(base)) continue
      const value = JSON.parse(strFromU8(e.bytes)) as Record<string, unknown>
      if (value?.format === 'my-space-backup') {
        progress('Nhập My Space')
        const r = await importBackup(parseBackup(value))
        report.reloadMySpace = true
        report.lines.push(`My Space: thêm ${r.added}, cập nhật ${r.updated}, giữ bản mới hơn trên máy và thêm bản sao ${r.keptAsCopy}.`)
      } else if (value?.format === 'my-space-launcher' && value.config && typeof value.config === 'object') {
        saveConfig(value.config as SpaceConfig)
        report.lines.push(`Không gian: ${(value.config as SpaceConfig).groups?.length ?? 0} nhóm ô.`)
      } else if (value?.format === 'tasks-backup' && Array.isArray(value.tasks)) {
        const db = await getDb()
        if (!db) throw new Error('chưa nối được cloud')
        let n = 0
        for (const raw of value.tasks as Record<string, unknown>[]) {
          const { id, ...rest } = raw
          if (typeof id !== 'string' || !/^[A-Za-z0-9_\-.~:@+]{1,150}$/.test(id) || typeof rest.title !== 'string') continue
          await db.collection('tasks').doc(id).set(rest)
          n++
        }
        for (const raw of (Array.isArray(value.days) ? value.days : []) as Record<string, unknown>[]) {
          const { id, ...rest } = raw
          if (typeof id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(id)) await db.collection('days').doc(id).set(rest)
        }
        report.lines.push(`Việc: ${n} việc.`)
      } else if (value?.format === 'tanflow-backup' && value.keys && typeof value.keys === 'object') {
        const keys = Object.entries(value.keys as Record<string, unknown>).filter(([k, v]) => k.startsWith(TF_PREFIX) && typeof v === 'string')
        for (const [k, v] of keys) kvSet(k, v as string)
        report.lines.push(`TanFlow: ${keys.length} mục.`)
      } else if (isSotapPayload(value)) {
        // Cả bản sao lưu của artifact lẫn kết quả của /api/data trên web cũ (so-tap-tan.vercel.app/api/data):
        // cùng một dạng { weights, sessions, sets, photos }. Ảnh trên Vercel Blob không đọc được từ đây nên bỏ qua.
        const d = (value as { data: AppData }).data
        st.weights.push(...(d.weights ?? []))
        st.sessions.push(...(d.sessions ?? []))
        st.sets.push(...(d.sets ?? []))
        // Ảnh trong data.json trỏ vào artifact cũ: dùng file ảnh đi kèm trong .zip thay thế.
        report.lines.push(`Sổ tập Tân: ${d.weights?.length ?? 0} lần cân, ${d.sessions?.length ?? 0} buổi, ${d.sets?.length ?? 0} hiệp.`)
      } else if (value && typeof value === 'object' && Object.keys(value).some(k => k.startsWith(TF_PREFIX))) {
        // Dữ liệu TanFlow cũ dán từ localStorage của trang tanflow.vercel.app.
        const keys = Object.entries(value).filter(([k]) => k.startsWith(TF_PREFIX))
        for (const [k, v] of keys) kvSet(k, typeof v === 'string' ? v : JSON.stringify(v))
        report.lines.push(`TanFlow: ${keys.length} mục từ bản cũ.`)
      } else report.lines.push(`${base}: không nhận ra định dạng.`)
    } catch (err) {
      report.lines.push(`${base}: lỗi, ${err instanceof Error ? err.message : 'không đọc được'}.`)
    }
  }

  let uploaded = 0
  for (const e of photoFiles) {
    const base = e.name.split('/').pop() ?? e.name
    const date = DATE_IN_NAME.exec(base)![1]
    progress(`Tải ảnh ${uploaded + 1}/${photoFiles.length}`)
    try {
      const url = await uploadPhoto(date, base, e.bytes)
      st.photos.push({ date, url, note: '', uploadedAt: new Date().toISOString() })
      uploaded++
    } catch (err) {
      report.lines.push(`Ảnh ${base}: ${err instanceof Error ? err.message : 'không tải lên được'}.`)
    }
  }
  if (photoFiles.length) report.lines.push(`Ảnh tiến độ: ${uploaded}/${photoFiles.length} ảnh.`)

  if (st.weights.length || st.sessions.length || st.sets.length || st.photos.length) {
    progress('Lưu số liệu tập')
    await sotapApply(st)
    report.reloadSotap = true
    window.dispatchEvent(new Event(SOTAP_RELOAD_EVENT))
  }
  progress('Đẩy lên cloud')
  await flushAll()
  if (!report.lines.length) report.lines.push('Không có gì để nhập.')
  return report
}
