import { useMemo } from 'react'

import { encodeQRCode } from '../qr/qr-encoder'

interface ReceiptQRCodeProps {
  /** The value to encode (e.g. bill barcode). Non-sensitive only. */
  value: string
  /** Module size in pixels (larger = easier to scan, larger print). */
  moduleSize?: number
  /** Quiet zone modules around the QR code (default 4 per spec). */
  quietZone?: number
}

export function ReceiptQRCode({
  value,
  moduleSize = 3,
  quietZone = 4,
}: ReceiptQRCodeProps) {
  const { matrix, size } = useMemo(() => {
    try {
      return encodeQRCode(value)
    } catch {
      return { matrix: [] as boolean[][], size: 0 }
    }
  }, [value])

  if (matrix.length === 0 || size === 0) {
    return (
      <div className="pos-receipt-qr-error">
        Unable to generate QR code.
      </div>
    )
  }

  const totalSize = size + quietZone * 2
  const cellPx = moduleSize
  const svgWidth = totalSize * cellPx
  const svgHeight = totalSize * cellPx

  return (
    <figure className="pos-receipt-qr-wrap">
      <svg
        className="pos-receipt-qr"
        width={svgWidth}
        height={svgHeight}
        viewBox={`0 0 ${totalSize} ${totalSize}`}
        role="img"
        aria-label={`QR code: ${value}`}
        shapeRendering="crispEdges"
      >
        <rect
          width={totalSize}
          height={totalSize}
          fill="#ffffff"
        />
        {matrix.map((row, y) =>
          row.map((cell, x) =>
            cell ? (
              <rect
                key={`${x}-${y}`}
                x={x + quietZone}
                y={y + quietZone}
                width={1}
                height={1}
                fill="#000000"
              />
            ) : null,
          ),
        )}
      </svg>
      <figcaption className="pos-receipt-qr-label">{value}</figcaption>
    </figure>
  )
}
