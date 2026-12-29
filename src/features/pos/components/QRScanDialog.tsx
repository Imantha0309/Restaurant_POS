import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'

import { decodeQRCode } from '../qr/qr-decoder'

interface QRScanDialogProps {
  open: boolean
  onClose: () => void
  onScanResult: (value: string) => void
}

/**
 * Camera-based QR code scanner dialog.
 *
 * Requests camera access, displays a live preview, and continuously attempts
 * to decode QR codes from video frames. Falls back to manual entry when the
 * camera is unavailable or permission is denied.
 */
export function QRScanDialog({
  open,
  onClose,
  onScanResult,
}: QRScanDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameRef = useRef<number | null>(null)
  const decodeFnRef = useRef<(() => void) | null>(null)
  const lastDecodeRef = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const [manualValue, setManualValue] = useState('')
  const [manualError, setManualError] = useState<string | null>(null)
  const [cameraAvailable, setCameraAvailable] = useState<boolean | null>(null)

  const stopCamera = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    decodeFnRef.current = null
    const stream = streamRef.current
    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const startScanning = useCallback(async (): Promise<string | null> => {
    setCameraAvailable(null)

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraAvailable(false)
      return 'Camera access is not supported in this browser.'
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      streamRef.current = stream
      const video = videoRef.current
      if (!video) {
        stream.getTracks().forEach((t) => t.stop())
        setCameraAvailable(false)
        return 'Unable to initialise video preview.'
      }
      video.srcObject = stream
      setCameraAvailable(true)

      await new Promise<void>((resolve, reject) => {
        if (video.readyState >= 2) { resolve(); return }
        video.onloadedmetadata = () => resolve()
        video.onerror = () => reject(new Error('Video failed to load'))
      })

      video.play()
      return null
    } catch (cause) {
      setCameraAvailable(false)
      if (cause instanceof Error) {
        if (/permission/i.test(cause.message)) {
          return 'Camera permission was denied. Enter the receipt number manually below.'
        } else if (/not found/i.test(cause.message) || /no camera/i.test(cause.message) || /devices/i.test(cause.message)) {
          return 'No camera found on this device. Enter the receipt number manually below.'
        }
        return `Camera access failed: ${cause.message}`
      }
      return 'Camera access failed. Enter the receipt number manually below.'
    }
  }, [])

  const decodeFrame = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    const decodeFn = decodeFnRef.current
    if (!video || !canvas || !decodeFn) return

    const videoWidth = video.videoWidth
    const videoHeight = video.videoHeight
    if (videoWidth === 0 || videoHeight === 0) return

    // Decoding runs on the UI thread: at most 5 times a second, at most 640px wide.
    if (performance.now() - lastDecodeRef.current < 200) {
      frameRef.current = requestAnimationFrame(decodeFn)
      return
    }
    lastDecodeRef.current = performance.now()

    const width = Math.min(videoWidth, 640)
    const height = Math.round((videoHeight * width) / videoWidth)
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return

    ctx.drawImage(video, 0, 0, width, height)

    try {
      const imageData = ctx.getImageData(0, 0, width, height)
      const result = decodeQRCode(imageData)
      if (result.success && result.text) {
        stopCamera()
        onScanResult(result.text)
        return
      }
    } catch {
      // Ignore decode errors on individual frames; keep scanning.
    }

    frameRef.current = requestAnimationFrame(decodeFn)
  }, [onScanResult, stopCamera])

  // Keep the decode function ref in sync for the recursive animation callback.
  useEffect(() => {
    decodeFnRef.current = decodeFrame
  }, [decodeFrame])

  // Start scanning when the dialog opens.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      void startScanning().then((cameraError) => {
        if (cancelled) return
        if (cameraError) {
          setError(cameraError)
          return
        }
        const video = videoRef.current
        const decodeFn = decodeFnRef.current
        if (video && decodeFn) {
          frameRef.current = requestAnimationFrame(decodeFn)
        }
      })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
      stopCamera()
    }
  }, [open, startScanning, stopCamera])

  const handleManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = manualValue.trim()
    if (!value) return
    setManualError(null)
    stopCamera()
    onScanResult(value)
  }

  if (!open) return null

  return (
    <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Scan QR code">
      <div className="pos-dialog pos-qr-scan-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>Scan Receipt QR Code</h2>
            <p>
              Point the camera at the QR code printed on the receipt to open the bill.
            </p>
          </div>
          <button
            type="button"
            className="pos-dialog-close"
            onClick={() => { stopCamera(); onClose() }}
            aria-label="Close QR scanner"
          >
            Close
          </button>
        </header>

        <div className="pos-dialog-body">
          {error ? (
            <div className="pos-checkout-error" role="alert">{error}</div>
          ) : null}

          {cameraAvailable === false ? (
            <div className="pos-qr-scan-unavailable">
              <p>Camera unavailable. Enter the receipt barcode manually:</p>
              <form className="pos-qr-scan-manual-form" onSubmit={handleManualSubmit}>
                <input
                  id="pos-qr-scan-manual"
                  className="pos-qr-scan-manual-input"
                  type="text"
                  value={manualValue}
                  onChange={(e) => { setManualValue(e.target.value); setManualError(null) }}
                  placeholder="Bill barcode (e.g. BILL-20261222-123456)"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                />
                {manualError ? <p className="pos-qr-scan-error" role="alert">{manualError}</p> : null}
                <div className="pos-qr-scan-manual-actions">
                  <button type="submit" className="pos-dialog-btn primary">Open Bill</button>
                  <button type="button" className="pos-dialog-btn" onClick={() => { setCameraAvailable(null); startScanning() }}>
                    Try camera again
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <>
              <div className="pos-qr-scan-preview-wrap">
                <video
                  ref={videoRef}
                  className="pos-qr-scan-video"
                  autoPlay
                  playsInline
                  muted
                />
                <canvas ref={canvasRef} className="pos-qr-scan-canvas" style={{ display: 'none' }} />
                <div className="pos-qr-scan-overlay">
                  <div className="pos-qr-scan-frame" />
                  <p className="pos-qr-scan-instruction">Align the QR code within the frame</p>
                </div>
              </div>

              <form className="pos-qr-scan-manual-form" onSubmit={handleManualSubmit}>
                <label className="pos-qr-scan-manual-label">Or enter barcode manually</label>
                <input
                  id="pos-qr-scan-manual"
                  className="pos-qr-scan-manual-input"
                  type="text"
                  value={manualValue}
                  onChange={(e) => { setManualValue(e.target.value); setManualError(null) }}
                  placeholder="Bill barcode"
                  autoComplete="off"
                  spellCheck={false}
                />
                {manualError ? <p className="pos-qr-scan-error" role="alert">{manualError}</p> : null}
                <button type="submit" className="pos-dialog-btn primary">Open Bill</button>
              </form>
            </>
          )}
        </div>

        <footer className="pos-dialog-footer">
          <button type="button" className="pos-dialog-btn" onClick={() => { stopCamera(); onClose() }}>
            Cancel
          </button>
        </footer>
      </div>
    </div>
  )
}
