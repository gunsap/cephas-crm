// Excel / PDF export. In the hosted artifact, files go through the viewer's
// downloads capability; elsewhere a normal browser download is used.
import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

export type Col = { key: string; label: string; money?: boolean; num?: boolean }

async function save(filename: string, data: Blob) {
  const claude = (window as any).claude
  if (claude?.use) {
    try {
      const dl = await claude.use('downloads')
      if (dl) { await dl.save({ filename, data }); return }
    } catch (e: any) { if (e?.code && e.code !== 'not_granted') throw e }
  }
  const url = URL.createObjectURL(data)
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function toExcel(name: string, cols: Col[], rows: any[], meta?: string) {
  const header = cols.map((c) => c.label)
  const body = rows.map((r) => cols.map((c) => r[c.key] ?? ''))
  const aoa = meta ? [[meta], [], header, ...body] : [header, ...body]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = cols.map((c) => ({ wch: Math.max(10, Math.min(40, c.label.length + 4)) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 30))
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  await save(`${name.replace(/[^\w-]+/g, '_')}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
}

export async function toPdf(title: string, cols: Col[], rows: any[], subtitle?: string) {
  const doc = new jsPDF({ orientation: cols.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
  doc.setFillColor(26, 58, 138); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 54, 'F')
  doc.setTextColor(255); doc.setFontSize(15); doc.text(title, 32, 33)
  doc.setFontSize(9); doc.text('Cephas Group CRM', doc.internal.pageSize.getWidth() - 32, 33, { align: 'right' })
  doc.setTextColor(60); doc.setFontSize(9); if (subtitle) doc.text(subtitle, 32, 74)
  autoTable(doc, {
    startY: subtitle ? 86 : 70,
    head: [cols.map((c) => c.label)],
    body: rows.map((r) => cols.map((c) => fmtCell(r[c.key], c))),
    styles: { fontSize: 8, cellPadding: 4 }, headStyles: { fillColor: [6, 50, 59] },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, c.money || c.num ? { halign: 'right' } : {}])),
  })
  await save(`${title.replace(/[^\w-]+/g, '_')}.pdf`, doc.output('blob'))
}
const fmtCell = (v: any, c: Col) => (v == null ? '' : c.money ? 'INR ' + Math.round(Number(v)).toLocaleString('en-IN') : c.num ? Number(v).toLocaleString('en-IN') : String(v))
export { save as saveFile }
