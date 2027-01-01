import PDFDocument from 'pdfkit'
import type { ReportData } from './report-builder.js'

function lkr(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const value = Math.abs(cents) / 100
  return `${sign}Rs. ${value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(date: Date): string {
  const shifted = new Date(date.getTime() + 330 * 60_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
}

export function reportFilename(data: ReportData): string {
  const branch = data.branchId ? `-${data.branchId.replace(/[^a-zA-Z0-9_-]/g, '')}` : ''
  return `lankaserve-${data.period.filenamePart}${branch}.pdf`
}

export function buildReportPdf(data: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: data.period.label, Author: 'LankaServe RMS' } })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const teal = '#0B3B36'
    const gold = '#B48A2F'
    const gray = '#5B6B69'
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right

    doc.fillColor(teal).font('Helvetica-Bold').fontSize(20).text('LankaServe RMS', { align: 'left' })
    doc.moveDown(0.2)
    doc.fillColor(gold).fontSize(13).text(data.period.label)
    doc.fillColor(gray).font('Helvetica').fontSize(9)
    doc.text(`Branch: ${data.branchName}`)
    doc.text(`Period: ${formatDate(data.period.from)} to ${formatDate(data.period.to)} (Sri Lanka time)`)
    doc.text(`Generated: ${formatDate(data.generatedAt)}`)
    doc.moveDown(1)

    doc.fillColor(teal).font('Helvetica-Bold').fontSize(12).text('Summary')
    doc.moveDown(0.4)
    const summaryRows: Array<[string, string]> = [
      ['Sales count', String(data.salesCount)],
      ['Subtotal', lkr(data.subtotalCents)],
      ['Service charge', lkr(data.serviceChargeCents)],
      ['Government tax', lkr(data.taxCents)],
      ['Discount', `-${lkr(data.discountCents)}`],
      ['Total sales', lkr(data.totalCents)],
    ]
    for (const [label, value] of summaryRows) {
      const isTotal = label === 'Total sales'
      doc.fillColor(isTotal ? teal : gray).font(isTotal ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
      doc.text(label, doc.page.margins.left, undefined, { width: width - 160, continued: false })
      doc.text(value, doc.page.margins.left + width - 160, doc.y - 12, { width: 160, align: 'right' })
      doc.moveDown(0.25)
    }
    doc.moveDown(0.8)

    doc.fillColor(teal).font('Helvetica-Bold').fontSize(12).text('Payment methods')
    doc.moveDown(0.4)
    if (data.payments.length === 0) {
      doc.fillColor(gray).font('Helvetica').fontSize(10).text('No sales in this period.')
    } else {
      for (const row of data.payments) {
        doc.fillColor(gray).font('Helvetica').fontSize(10)
        doc.text(`${row.method} (${row.sales})`, { width: width - 160 })
        doc.text(lkr(row.totalCents), doc.page.margins.left + width - 160, doc.y - 12, { width: 160, align: 'right' })
        doc.moveDown(0.25)
      }
    }
    doc.moveDown(0.8)

    doc.fillColor(teal).font('Helvetica-Bold').fontSize(12).text('Top items')
    doc.moveDown(0.4)
    if (data.topItems.length === 0) {
      doc.fillColor(gray).font('Helvetica').fontSize(10).text('No items in this period.')
    } else {
      for (const item of data.topItems) {
        doc.fillColor(gray).font('Helvetica').fontSize(10)
        doc.text(`${item.name} x ${item.quantity}`, doc.page.margins.left, undefined, { width: width - 120, lineBreak: false, ellipsis: true })
        doc.text(lkr(item.totalCents), doc.page.margins.left + width - 120, doc.y, { width: 120, align: 'right' })
        doc.moveDown(0.35)
      }
    }

    doc.moveDown(1.2)
    doc.fillColor(gray).font('Helvetica').fontSize(8).text('Generated automatically by LankaServe RMS. Values use synced sales data.', { width })
    doc.end()
  })
}
