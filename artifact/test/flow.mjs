// Thử luồng thật: viết -> lên cloud; nhập CSV cân nặng; xuất .zip; mở máy "mới" chỉ có dữ liệu cloud.
//   node test/flow.mjs <file-weights.csv> [thư-mục-ảnh]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openApp } from './smoke.mjs'

const CSV = process.argv[2]
const SHOTS = resolve(process.argv[3] || '.shots')
mkdirSync(SHOTS, { recursive: true })
const ok = (cond, msg) => console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`)

const a = await openApp()
let zip = null
await a.ctx.exposeFunction('__saveDownload', (name, b64) => {
  zip = { name, buf: Buffer.from(b64, 'base64') }
  writeFileSync(join(SHOTS, name), zip.buf)
})
await a.p.goto(`${a.ORIGIN}/#write`)
await a.p.waitForSelector('.ProseMirror', { timeout: 20000 })
await a.p.click('.ProseMirror h1')
await a.p.keyboard.press('End')
await a.p.keyboard.type(' - đồng bộ cloud')
await a.p.waitForTimeout(3500)
const cloudHasText = await a.p.evaluate(() => (localStorage.getItem('__mockdb') || '').includes('đồng bộ cloud'))
ok(cloudHasText, 'Write: chữ vừa gõ đã lên cloud')

// Nhập CSV cân nặng qua Cài đặt.
await a.p.click('.rail-footer .icon-button >> nth=0')
await a.p.waitForSelector('#settings-data')
await a.p.screenshot({ path: join(SHOTS, 'settings.png') })
await a.p.getByText(/Nhập dữ liệu|Import data/).first().click()
await a.p.setInputFiles('#data-import-files', CSV)
await a.p.waitForTimeout(600)
await a.p.screenshot({ path: join(SHOTS, 'import-before.png') })
await a.p.locator('.data-import .button.primary').click({ timeout: 8000 })
await a.p.waitForSelector('.data-log', { timeout: 20000 })
const log = await a.p.textContent('.data-log')
console.log('     import log:', log.replace(/\n/g, ' | '))
ok(/6 lần cân/.test(log), 'Import CSV: 6 lần cân')
await a.p.locator('.modal-header .icon-button').last().click()
await a.p.locator('.modal-header .icon-button').last().click()

// Xuất .zip
await a.p.click('.rail-footer .icon-button >> nth=0')
await a.p.getByText(/Tải bản sao lưu|Download a backup/).first().click()
for (let i = 0; i < 40 && !zip; i++) await a.p.waitForTimeout(250)
ok(!!zip, `Xuất: nhận được ${zip?.name} (${zip ? Math.round(zip.buf.length / 1024) : 0} KB)`)
await a.p.locator('.modal-header .icon-button').last().click()

// Health -> Tiến độ có cân nặng
await a.p.goto(`${a.ORIGIN}/#health`)
await a.p.waitForTimeout(2500)
await a.p.locator('.ms-sotap .side-nav button').nth(2).click()
await a.p.waitForTimeout(1200)
await a.p.screenshot({ path: join(SHOTS, 'health-progress.png') })
const healthText = await a.p.textContent('.ms-sotap')
ok(/68/.test(healthText), 'Health: thấy cân nặng 68 kg')

// TanFlow: đổi chế độ hẹn giờ -> trạng thái lên cloud
await a.p.goto(`${a.ORIGIN}/#work`)
await a.p.waitForTimeout(2000)
await a.p.screenshot({ path: join(SHOTS, 'work-vi.png') })
const cloud = await a.p.evaluate(() => JSON.parse(localStorage.getItem('__mockdb') || '{}'))
const keys = Object.keys(cloud)
ok(keys.some(k => k.startsWith('st_days/2026-10-30')), 'Cloud có ngày 2026-10-30 của Sổ tập')
console.log('     cloud keys:', keys.length, keys.filter(k => !k.startsWith('st_days')).join(', '))

// Máy mới: chỉ có dữ liệu cloud (không IndexedDB, không localStorage của app)
const b = await openApp({ width: 390, height: 844, mobile: true, seed: JSON.stringify(cloud) })
await b.p.goto(`${b.ORIGIN}/#write`)
await b.p.waitForSelector('.ProseMirror', { timeout: 20000 })
await b.p.waitForTimeout(1500)
const restored = await b.p.textContent('.ProseMirror')
ok(/đồng bộ cloud/.test(restored), 'Máy mới: trang viết lấy từ cloud')
await b.p.screenshot({ path: join(SHOTS, 'mobile-write.png') })
await b.p.goto(`${b.ORIGIN}/#health`)
await b.p.waitForTimeout(3000)
await b.p.screenshot({ path: join(SHOTS, 'mobile-health.png') })
await b.p.goto(`${b.ORIGIN}/#work`)
await b.p.waitForTimeout(2500)
await b.p.screenshot({ path: join(SHOTS, 'mobile-work.png') })

const errs = [...a.errors, ...b.errors].filter(e => !/Failed to fetch|ERR_FAILED/.test(e))
console.log(errs.length ? 'errors:\n' + errs.join('\n') : 'no unexpected errors')
await a.browser.close()
await b.browser.close()
