// Đổi câu trả lời Markdown của Claude thành HTML an toàn để hiển thị hoặc chèn vào trang Viết.
// Mọi chữ đều được thoát (& < > " ') trước, chỉ thêm lại các thẻ định dạng tự tạo.

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_([^_]+)_(?=[\s).,!?]|$)/g, '$1<em>$2</em>')
}

export function mdToHtml(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let para: string[] = []
  let table: string[][] = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`)
    para = []
  }
  const flushList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  const flushTable = () => {
    if (!table.length) return
    const rows = table.filter(r => !r.every(c => /^:?-{2,}:?$/.test(c.trim())))
    const [head, ...body] = rows
    out.push(
      `<table><thead><tr>${head.map(c => `<th>${inline(c.trim())}</th>`).join('')}</tr></thead><tbody>${body
        .map(r => `<tr>${r.map(c => `<td>${inline(c.trim())}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`,
    )
    table = []
  }
  for (const line of lines) {
    const t = line.trim()
    if (t.startsWith('|') && t.endsWith('|')) {
      flushPara()
      flushList()
      table.push(t.slice(1, -1).split('|'))
      continue
    }
    flushTable()
    const h = /^(#{1,4})\s+(.*)$/.exec(t)
    const ul = /^[-*•]\s+(.*)$/.exec(t)
    const ol = /^\d+[.)]\s+(.*)$/.exec(t)
    if (!t) {
      flushPara()
      flushList()
    } else if (h) {
      flushPara()
      flushList()
      out.push(`<h${Math.min(h[1].length + 2, 5)}>${inline(h[2])}</h${Math.min(h[1].length + 2, 5)}>`)
    } else if (ul || ol) {
      flushPara()
      const kind = ul ? 'ul' : 'ol'
      if (list !== kind) {
        flushList()
        out.push(`<${kind}>`)
        list = kind
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`)
    } else {
      flushList()
      para.push(t)
    }
  }
  flushPara()
  flushList()
  flushTable()
  return out.join('')
}
