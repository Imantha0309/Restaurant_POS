import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'

import { getElectronApi, unwrap, usingBrowserMock } from '../../../services/ipc'
import type { PosSaleRecord } from '../../../types/electron-api'
import { findArchivedBill, readBillArchive } from '../bill-archive'
import { ReceiptView, type PaperWidth } from './ReceiptView'

const PAPER_KEY = 'lankaserve.pos.paper-width'
const PAGE_STYLE_ID = 'pos-receipt-page-size'

/** Printable width of the roll, in millimetres. */
const CONTENT_WIDTH_MM: Record<PaperWidth, number> = { '58': 48, '80': 72 }
/** Full roll width, used as the printed page width. */
const PAGE_WIDTH_MM: Record<PaperWidth, number> = { '58': 58, '80': 80 }

function readPaperWidth(): PaperWidth {
  try {
    return localStorage.getItem(PAPER_KEY) === '58' ? '58' : '80'
  } catch {
    return '80'
  }
}

function upsertPageStyle(text: string): void {
  let style = document.getElementById(PAGE_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = PAGE_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = text
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

interface PrintReceiptDialogProps {
  sale: PosSaleRecord
  restaurantName: string
  branchName: string
  terminalId: string
  thankYouMessage: string
  /** Opened from a barcode scan: the bill was already paid, so label it as a reprint. */
  initialReprint?: boolean
  /** When true, prints the receipt automatically as soon as the dialog mounts. */
  autoPrint?: boolean
  /** Reports the outcome of an automatic print so the caller can handle success/failure. */
  onPrintResult?: (result: { printed: boolean; reason: string | null }) => void
  onClose: () => void
}

export function PrintReceiptDialog({
  sale,
  restaurantName,
  branchName,
  terminalId,
  thankYouMessage,
  initialReprint = false,
  autoPrint = false,
  onPrintResult,
  onClose,
}: PrintReceiptDialogProps) {
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(readPaperWidth)
  const [activeSale, setActiveSale] = useState<PosSaleRecord>(sale)
  const [isReprint, setIsReprint] = useState(initialReprint)
  const [scanValue, setScanValue] = useState('')
  const [scanError, setScanError] = useState<string | null>(null)
  const [printRoot, setPrintRoot] = useState<HTMLElement | null>(null)
  const [printing, setPrinting] = useState(false)
  const [printNote, setPrintNote] = useState<string | null>(null)
  const scanRef = useRef<HTMLInputElement>(null)
  const autoPrinted = useRef(false)

  // The receipt is portalled to <body> so `@media print` can hide the whole app
  // and leave nothing but the thermal receipt on the page.
  useEffect(() => {
    const node = document.createElement('div')
    node.className = 'pos-receipt-print-root'
    document.body.appendChild(node)
    // oxlint-disable-next-line react/set-state-in-effect -- the portal target only exists after mount.
    setPrintRoot(node)
    return () => {
      node.remove()
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(PAPER_KEY, paperWidth)
    } catch {
      // ignore storage failures
    }
  }, [paperWidth])

  // Lay the receipt out off-screen at the roll width and return its height in
  // millimetres. Printing a bill onto a Letter/A4 page makes the printer shrink
  // it to a sliver, so the page has to match the roll.
  const measureReceiptHeight = useCallback((): number => {
    const node = printRoot
    const receipt = node?.querySelector<HTMLElement>('.pos-receipt')
    if (!node || !receipt) return 200

    node.classList.add('is-measuring')
    // oxlint-disable-next-line react/immutability -- this is a detached DOM node, not React state.
    node.style.width = `${CONTENT_WIDTH_MM[paperWidth]}mm`
    const heightPx = receipt.getBoundingClientRect().height
    node.classList.remove('is-measuring')
    node.style.width = ''

    if (!heightPx) return 200
    // The measuring styles mirror the print typography; keep a small margin for
    // rounding so the last line is never pushed onto a second page.
    return Math.round(Math.min(1000, Math.max(60, (heightPx * 25.4) / 96 + 4)))
  }, [paperWidth, printRoot])

  const applyPageSize = useCallback((): number => {
    const heightMm = measureReceiptHeight()
    upsertPageStyle(
      `@media print { @page { size: ${PAGE_WIDTH_MM[paperWidth]}mm ${heightMm}mm; margin: 0; } }`,
    )
    return heightMm
  }, [measureReceiptHeight, paperWidth])

  const performPrint = useCallback(async (): Promise<{ printed: boolean; reason: string | null }> => {
    const heightMm = applyPageSize()
    setPrintNote(null)

    // Give the freshly injected @page rule a frame to take effect.
    await nextPaint()

    const bridge = usingBrowserMock() ? null : getElectronApi().printer
    if (!bridge) {
      window.print()
      return { printed: true, reason: null }
    }

    setPrinting(true)
    try {
      const result = unwrap(await bridge.printReceipt({ paperWidth, heightMm }))
      if (result.printed) {
        setPrintNote('Receipt sent to the printer.')
        return { printed: true, reason: null }
      } else if (result.reason && !/cancel/i.test(result.reason)) {
        setPrintNote(`Could not print: ${result.reason}`)
        return { printed: false, reason: result.reason }
      } else {
        setPrintNote('Printing was cancelled.')
        return { printed: false, reason: null }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not print the receipt.'
      setPrintNote(message)
      return { printed: false, reason: message }
    } finally {
      setPrinting(false)
    }
  }, [applyPageSize, paperWidth, setPrinting, setPrintNote])

  const handlePrint = async () => {
    const result = await performPrint()
    onPrintResult?.(result)
  }

  // Keep the page size in sync so Ctrl+P and the Print button both match the roll.
  useEffect(() => {
    if (!printRoot) return
    applyPageSize()
  }, [applyPageSize, printRoot, activeSale])

  // Auto-print as soon as the dialog mounts (after a successful payment). The
  // print root and page size must be ready first. Only print once per mount so
  // re-renders don't retrigger printing.
  useEffect(() => {
    if (!autoPrint || !printRoot || autoPrinted.current) return
    autoPrinted.current = true
    performPrint().then((result) => {
      onPrintResult?.(result)
    })
  }, [autoPrint, printRoot, performPrint, onPrintResult])

  useEffect(() => () => {
    document.getElementById(PAGE_STYLE_ID)?.remove()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleScan = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const needle = scanValue.trim()
    if (!needle) return

    const directMatch =
      (activeSale.barcode ?? '').toUpperCase() === needle.toUpperCase() ||
      activeSale.receiptNo.toUpperCase() === needle.toUpperCase()
    if (directMatch) {
      setActiveSale(activeSale)
      setScanError(null)
      setScanValue('')
      return
    }

    const archived = findArchivedBill(needle)
    if (!archived) {
      const known = readBillArchive().length
      setScanError(
        known === 0
          ? 'No bills stored on this terminal yet. Complete a payment first.'
          : `No bill found for "${needle}" on this terminal.`,
      )
      return
    }

    setActiveSale(archived)
    setIsReprint(true)
    setScanError(null)
    setScanValue('')
    scanRef.current?.blur()
  }

  return (
    <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Print receipt">
      <div className="pos-dialog pos-print-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>{isReprint ? 'Bill details' : 'Print Receipt'}</h2>
            <p>
              {isReprint ? 'Opened from a barcode scan' : `Receipt ${activeSale.receiptNo}`} ·{' '}
              {paperWidth}mm thermal paper
            </p>
          </div>
          <button type="button" className="pos-dialog-close" onClick={onClose} aria-label="Close print dialog">
            Close
          </button>
        </header>

        <div className="pos-dialog-body pos-print-dialog-body">
          <div className="pos-print-preview" aria-label="Receipt preview">
            <ReceiptView
              sale={activeSale}
              restaurantName={restaurantName}
              branchName={branchName}
              terminalId={terminalId}
              paperWidth={paperWidth}
              thankYouMessage={thankYouMessage}
              scanHint="Scan this barcode at the till to reopen the bill"
            />
          </div>

          <aside className="pos-print-controls">
            <fieldset className="pos-print-field">
              <legend>Paper width</legend>
              <div className="pos-print-paper-toggle" role="group" aria-label="Paper width">
                {(['58', '80'] as const).map((width) => (
                  <button
                    key={width}
                    type="button"
                    className={`pos-dialog-btn${paperWidth === width ? ' is-active' : ''}`}
                    aria-pressed={paperWidth === width}
                    onClick={() => setPaperWidth(width)}
                  >
                    {width}mm
                  </button>
                ))}
              </div>
            </fieldset>

            <form className="pos-print-field" onSubmit={handleScan}>
              <label className="pos-print-field-label" htmlFor="pos-scan-barcode">
                Scan bill barcode
              </label>
              <input
                id="pos-scan-barcode"
                ref={scanRef}
                className="pos-print-scan-input"
                type="text"
                value={scanValue}
                onChange={(event) => {
                  setScanValue(event.target.value)
                  setScanError(null)
                }}
                placeholder="Scan or type the barcode"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
              />
              <div className="pos-print-scan-actions">
                <button type="submit" className="pos-dialog-btn">Scan Details</button>
                {isReprint ? (
                  <button
                    type="button"
                    className="pos-dialog-btn"
                    onClick={() => {
                      setActiveSale(sale)
                      setIsReprint(false)
                      setScanError(null)
                    }}
                  >
                    Current bill
                  </button>
                ) : null}
              </div>
              {scanError ? <p className="pos-print-scan-error" role="alert">{scanError}</p> : null}
            </form>

            <p className="pos-print-note">
              Printing opens the system dialog with the bill already set to {paperWidth}mm paper and no
              margins. Pick your thermal printer and print — only the receipt is sent.
            </p>
            {printNote ? <p className="pos-print-status" role="status">{printNote}</p> : null}
          </aside>
        </div>

        <footer className="pos-dialog-footer">
          <button type="button" className="pos-dialog-btn" onClick={onClose}>Close</button>
          <button
            type="button"
            className="pos-dialog-btn primary"
            onClick={handlePrint}
            disabled={!printRoot || printing}
          >
            {printing ? 'Printing…' : 'Print'}
          </button>
        </footer>
      </div>

      {printRoot
        ? createPortal(
            <ReceiptView
              sale={activeSale}
              restaurantName={restaurantName}
              branchName={branchName}
              terminalId={terminalId}
              paperWidth={paperWidth}
              thankYouMessage={thankYouMessage}
              scanHint="Scan this barcode at the till to reopen the bill"
            />,
            printRoot,
          )
        : null}
    </div>
  )
}
