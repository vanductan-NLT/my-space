import type { Table, Transaction } from 'dexie'
import { db } from 'myspace/lib/db'
import { Mirror } from '../cloud/mirror'

// Nối cơ sở dữ liệu Dexie (IndexedDB) của My Space với kho của artifact.
// IndexedDB vẫn là bản làm việc trên máy (mở nhanh, chạy khi mất mạng); kho của artifact là bản gốc.
// Lúc mở app: đẩy thay đổi còn treo, tải toàn bộ từ kho về đè lên máy (trừ bản ghi còn treo),
// rồi gắn hook để mỗi lần ghi xong một giao dịch thì báo mirror đẩy bản ghi đó lên.

type Spec = { name: 'documents' | 'boards' | 'folders' | 'pages' | 'pageDocs'; pkOfRow(row: Record<string, unknown>): unknown }

const SPECS: Spec[] = [
  { name: 'documents', pkOfRow: r => r.id },
  { name: 'boards', pkOfRow: r => r.id },
  { name: 'folders', pkOfRow: r => r.id },
  { name: 'pages', pkOfRow: r => r.id },
  { name: 'pageDocs', pkOfRow: r => [r.pageId, r.path] },
]

const keyOf = (pk: unknown): string => (Array.isArray(pk) ? JSON.stringify(pk) : String(pk))
const pkOf = (key: string): unknown => (key.startsWith('[') ? JSON.parse(key) : key)

let applying = false
const byTx = new WeakMap<object, [Mirror, string][]>()

function queue(tx: Transaction | undefined, m: Mirror, key: string) {
  if (!tx) {
    m.mark(key)
    return
  }
  let list = byTx.get(tx)
  if (!list) {
    const items: [Mirror, string][] = []
    list = items
    byTx.set(tx, items)
    tx.on('complete', () => items.forEach(([mm, k]) => mm.mark(k)))
  }
  list.push([m, key])
}

export const mySpaceMirrors: Mirror[] = []

export type BootResult = { ok: boolean; error?: string }

/** Gọi trước khi vẽ My Space. Không bao giờ ném lỗi: lỗi thì app chạy bằng dữ liệu trên máy. */
export async function bootMySpaceCloud(): Promise<BootResult> {
  const pairs = SPECS.map(spec => {
    const table = db.table(spec.name) as Table<Record<string, unknown>, unknown>
    const mirror = new Mirror(`ms_${spec.name}`, {
      read: async key => {
        const row = await table.get(pkOf(key) as never)
        return row === undefined ? undefined : JSON.stringify(row)
      },
    })
    mySpaceMirrors.push(mirror)
    return { spec, table, mirror }
  })

  // 1. Thay đổi còn treo từ lần trước lên kho trước.
  await Promise.all(pairs.map(p => p.mirror.flushNow()))

  // 2. Tải bản trên kho về máy.
  let result: BootResult = { ok: true }
  try {
    const remotes = await Promise.all(pairs.map(p => p.mirror.table.loadAll()))
    applying = true
    await db.transaction(
      'rw',
      pairs.map(p => p.table),
      async () => {
        for (let i = 0; i < pairs.length; i++) {
          const { table, mirror } = pairs[i]
          const remote = remotes[i]
          const pending = mirror.pendingKeys()
          const localKeys = (await table.toCollection().primaryKeys()).map(keyOf)
          const gone = localKeys.filter(k => !remote.has(k) && !pending.has(k))
          if (gone.length) await table.bulkDelete(gone.map(pkOf) as never[])
          const rows: Record<string, unknown>[] = []
          for (const [k, json] of remote) {
            if (pending.has(k)) continue
            try {
              rows.push(JSON.parse(json))
            } catch {
              /* bản ghi hỏng trên kho: bỏ qua */
            }
          }
          if (rows.length) await table.bulkPut(rows)
        }
      },
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    result = { ok: false, error: msg === 'no-db' ? 'offline' : msg }
  } finally {
    applying = false
  }

  // 3. Từ giờ mọi lần ghi đều được đẩy lên.
  for (const { spec, table, mirror } of pairs) {
    table.hook('creating', function (pk, row, tx) {
      if (!applying) queue(tx, mirror, keyOf(pk ?? spec.pkOfRow(row)))
    })
    table.hook('updating', function (_mods, pk, _row, tx) {
      if (!applying) queue(tx, mirror, keyOf(pk))
    })
    table.hook('deleting', function (pk, _row, tx) {
      if (!applying) queue(tx, mirror, keyOf(pk))
    })
  }
  return result
}
