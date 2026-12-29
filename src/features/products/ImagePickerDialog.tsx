import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { getElectronApi, unwrap } from '../../services/ipc'
import type { MenuImageSearchResult } from '../../types/electron-api'

interface ImagePickerDialogProps {
  token: string | null
  initialQuery?: string
  onClose: () => void
  onSelect: (image: { dataUrl: string; label: string }) => void
}

type PickerTab = 'online' | 'upload'

interface ImagePreview {
  dataUrl: string
  label: string
  sourceId?: string
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const ALLOWED_UPLOAD_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

function licenseLabel(result: MenuImageSearchResult): string {
  return [result.license, result.licenseVersion].filter(Boolean).join(' ')
}

export function ImagePickerDialog({
  token,
  initialQuery = '',
  onClose,
  onSelect,
}: ImagePickerDialogProps) {
  const [tab, setTab] = useState<PickerTab>('online')
  const [query, setQuery] = useState(initialQuery.trim())
  const [results, setResults] = useState<MenuImageSearchResult[]>([])
  const [searched, setSearched] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<ImagePreview | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const runSearch = async (event: FormEvent) => {
    event.preventDefault()
    const text = query.trim()
    if (text.length < 2) {
      setSearchError('Enter at least 2 characters to search images.')
      return
    }
    if (!token) {
      setSearchError('Sign in to search online images.')
      return
    }
    setSearching(true)
    setSearchError(null)
    try {
      const images = unwrap(await getElectronApi().menu.searchImages(token, text))
      setResults(images)
      setSearched(true)
    } catch (cause) {
      setResults([])
      setSearched(false)
      setSearchError(cause instanceof Error ? cause.message : 'Unable to search images right now.')
    } finally {
      setSearching(false)
    }
  }

  const chooseOnline = async (result: MenuImageSearchResult) => {
    if (!token || downloadingId) return
    setDownloadingId(result.id)
    setSearchError(null)
    try {
      const downloaded = unwrap(await getElectronApi().menu.fetchImage(token, result.imageUrl))
      setPreview({
        dataUrl: downloaded.dataUrl,
        label: `${result.title} · ${licenseLabel(result)}`,
        sourceId: result.id,
      })
    } catch (cause) {
      setSearchError(cause instanceof Error ? cause.message : 'Unable to download the image.')
    } finally {
      setDownloadingId(null)
    }
  }

  const readUpload = (file: File | undefined) => {
    if (!file) return
    if (!ALLOWED_UPLOAD_TYPES.has(file.type)) {
      setUploadError('Choose a PNG, JPEG, WEBP or GIF image.')
      return
    }
    if (file.size === 0) {
      setUploadError('The selected image file is empty.')
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError('Image must be under 2MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) {
        setUploadError('Unable to read the selected image.')
        return
      }
      setUploadError(null)
      setPreview({ dataUrl, label: file.name })
    }
    reader.onerror = () => setUploadError('Unable to read the selected image.')
    reader.readAsDataURL(file)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    readUpload(event.dataTransfer.files?.[0])
  }

  return (
    <div
      className="pos-dialog-backdrop image-picker-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Choose menu item image"
    >
      <div className="pos-dialog image-picker-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>Choose Image</h2>
            <p>Search free-licence photos online or upload one from this computer.</p>
          </div>
          <button
            type="button"
            className="pos-dialog-close"
            onClick={onClose}
            aria-label="Close image picker"
          >
            Close
          </button>
        </header>

        <div className="pos-dialog-body image-picker-body">
          <div className="image-picker-tabs" role="tablist" aria-label="Image source">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'online'}
              className={`image-picker-tab${tab === 'online' ? ' is-active' : ''}`}
              onClick={() => setTab('online')}
            >
              <AppIcon name="search" size={15} />
              Search online
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'upload'}
              className={`image-picker-tab${tab === 'upload' ? ' is-active' : ''}`}
              onClick={() => setTab('upload')}
            >
              <AppIcon name="package" size={15} />
              Upload from computer
            </button>
          </div>

          {tab === 'online' ? (
            <div className="image-picker-panel" role="tabpanel" aria-label="Search online images">
              <form className="image-picker-search" onSubmit={(event) => void runSearch(event)}>
                <label className="image-picker-search-input">
                  <AppIcon name="search" size={16} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search dishes, e.g. egg hopper"
                    aria-label="Search free-licence images"
                    maxLength={80}
                    autoFocus
                  />
                </label>
                <button
                  type="submit"
                  className="pos-dialog-btn primary"
                  disabled={searching || !token}
                  title={token ? undefined : 'Sign in to search online images'}
                >
                  {searching ? 'Searching...' : 'Search'}
                </button>
              </form>
              <p className="image-picker-note">
                Results come from Openverse under free licences (CC0, CC BY, CC BY-SA, Public
                Domain). Search needs internet; the chosen picture is saved on this PC.
              </p>

              {searchError ? (
                <div className="pos-checkout-error" role="alert">{searchError}</div>
              ) : null}

              {searching ? (
                <div className="image-picker-state" role="status">Searching for images...</div>
              ) : results.length > 0 ? (
                <div className="image-picker-grid" aria-label="Image search results">
                  {results.map((result) => {
                    const busy = downloadingId === result.id
                    const isPreview = preview?.sourceId === result.id
                    return (
                      <button
                        key={result.id}
                        type="button"
                        className={`image-picker-card${isPreview ? ' is-selected' : ''}`}
                        onClick={() => void chooseOnline(result)}
                        disabled={Boolean(downloadingId)}
                        title={`${result.title} — ${licenseLabel(result)} by ${result.creator}`}
                      >
                        <img src={result.thumbnailUrl} alt={result.title} loading="lazy" />
                        <span className="image-picker-card-caption">
                          <strong>{result.title}</strong>
                          <span>
                            {licenseLabel(result)} · {result.creator}
                          </span>
                        </span>
                        {busy ? <span className="image-picker-card-busy">Downloading...</span> : null}
                      </button>
                    )
                  })}
                </div>
              ) : searched ? (
                <div className="image-picker-state">
                  No free-licence images found. Try a simpler search term.
                </div>
              ) : (
                <div className="image-picker-state">
                  Search for a dish name to see free-licence photos.
                </div>
              )}
            </div>
          ) : (
            <div className="image-picker-panel" role="tabpanel" aria-label="Upload an image file">
              <div
                className={`image-picker-dropzone${dragging ? ' is-dragging' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
              >
                <div className="image-picker-dropzone-icon" aria-hidden="true">
                  <AppIcon name="package" size={26} />
                </div>
                <strong>Drop an image here</strong>
                <span>PNG, JPEG, WEBP or GIF, up to 2MB</span>
                <button
                  type="button"
                  className="pos-dialog-btn"
                  onClick={() => fileRef.current?.click()}
                >
                  Browse files
                </button>
                <input
                  ref={fileRef}
                  className="image-picker-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    readUpload(event.target.files?.[0])
                    event.target.value = ''
                  }}
                  aria-label="Choose an image file from this computer"
                />
              </div>
              {uploadError ? (
                <div className="pos-checkout-error" role="alert">{uploadError}</div>
              ) : null}
            </div>
          )}
        </div>

        <footer className="pos-dialog-footer image-picker-footer">
          <div className="image-picker-preview">
            {preview ? (
              <>
                <img src={preview.dataUrl} alt="Selected image preview" />
                <div>
                  <span>Preview</span>
                  <strong>{preview.label}</strong>
                </div>
              </>
            ) : (
              <span className="image-picker-preview-empty">
                Pick an image to preview it before saving.
              </span>
            )}
          </div>
          <div className="image-picker-footer-actions">
            <button type="button" className="pos-dialog-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="pos-dialog-btn primary"
              disabled={!preview}
              onClick={() => {
                if (preview) onSelect(preview)
              }}
            >
              Use this image
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
