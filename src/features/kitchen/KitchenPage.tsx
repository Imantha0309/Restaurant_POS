import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { KitchenLineRecord, KitchenTicketRecord, MenuProduct } from '../../types/electron-api'
import {
  averageWaitMinutes,
  buildKitchenBoard,
  filterTickets,
  newTicketIds,
  readyMinutesAgo,
  stationsOnBoard,
  type KdsColumn,
  type KdsTicketView,
} from './kds-model'
import './kitchen.css'

interface KitchenPageProps {
  token: string | null
  warnMinutes: number
  lateMinutes: number
}

const POLL_MS = 2000
const UNDO_MS = 10_000
const LONG_PRESS_MS = 600

const ORDER_TYPES = [
  { key: 'dine_in', label: 'Dine-In' },
  { key: 'takeaway', label: 'Takeaway' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'express_bar', label: 'Express Bar' },
]

const COLUMNS: Array<{ key: KdsColumn; label: string }> = [
  { key: 'new', label: 'New' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
]

function orderTypeLabel(value: string): string {
  return ORDER_TYPES.find((type) => type.key === value)?.label ?? value.replace('_', ' ')
}

function hasAllergy(ticket: KitchenTicketRecord): boolean {
  const text = [ticket.note ?? '', ...ticket.lines.map((line) => line.modifier ?? '')]
    .join(' ')
    .toLowerCase()
  return text.includes('allerg')
}

function useKitchenBeep() {
  const contextRef = useRef<AudioContext | null>(null)
  return useCallback(() => {
    try {
      const AudioContextCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextCtor) return
      const context = contextRef.current ?? new AudioContextCtor()
      contextRef.current = context
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = 880
      gain.gain.value = 0.08
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start()
      oscillator.stop(context.currentTime + 0.18)
    } catch {
      // The sound is an alert; it must never break the board.
    }
  }, [])
}

function severityLabel(view: KdsTicketView): string {
  if (view.severity === 'late') return 'LATE'
  if (view.severity === 'warning') return 'WAITING LONG'
  return 'ON TIME'
}

function TicketCard({
  view,
  markedLineIds,
  busy,
  undoVisible,
  now,
  onAdvance,
  onLongPressItem,
}: {
  view: KdsTicketView
  markedLineIds: ReadonlySet<number>
  busy: boolean
  undoVisible: boolean
  now: number
  onAdvance: (orderId: number, action: 'start' | 'ready' | 'served' | 'undo') => void
  onLongPressItem: (line: KitchenLineRecord) => void
}) {
  const { ticket, column, elapsedMinutes, severity, activeLines, cancelledLines } = view
  const pressTimer = useRef(0)
  const readyAgo = column === 'ready' ? readyMinutesAgo(view, now) : null
  const forward =
    column === 'new' ? 'start' : column === 'preparing' ? 'ready' : column === 'ready' ? 'served' : null
  const forwardLabel =
    column === 'new'
      ? 'Start Preparing'
      : column === 'preparing'
        ? 'Mark Ready'
        : ticket.orderType === 'delivery'
          ? 'Handed Over'
          : 'Served'
  const itemCount = activeLines.reduce((total, line) => total + line.quantity, 0)

  const startPress = (line: KitchenLineRecord) => {
    window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => onLongPressItem(line), LONG_PRESS_MS)
  }
  const cancelPress = () => window.clearTimeout(pressTimer.current)

  return (
    <article className={`kds-card is-${severity}`}>
      <header className="kds-card-head">
        <strong className="kds-order-no">{ticket.orderNo}</strong>
        <span className={`kds-timer is-${severity}`}>
          <strong>{elapsedMinutes} min</strong>
          <small>{severityLabel(view)}</small>
        </span>
      </header>

      <div className="kds-card-meta">
        <span className="kds-place">
          {ticket.tableName
            ? `Table ${ticket.tableName}`
            : ticket.customerName ?? orderTypeLabel(ticket.orderType)}
        </span>
        <span className="kds-order-type">{orderTypeLabel(ticket.orderType)}</span>
        <span className="kds-item-count">
          {itemCount} {itemCount === 1 ? 'item' : 'items'}
        </span>
        {hasAllergy(ticket) ? <span className="kds-allergy">ALLERGY</span> : null}
      </div>

      {ticket.note ? <p className="kds-note">{ticket.note}</p> : null}

      <hr className="kds-divider" />

      <ul className="kds-items">
        {activeLines.map((line) => (
          <li
            key={line.id}
            className="kds-item"
            title="Long-press to mark sold out"
            onPointerDown={() => startPress(line)}
            onPointerUp={cancelPress}
            onPointerLeave={cancelPress}
            onPointerCancel={cancelPress}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="kds-qty">{line.quantity}×</span>
            <span className="kds-item-name">{line.name}</span>
            {markedLineIds.has(line.id) ? <span className="kds-badge is-added">ADDED</span> : null}
            {line.status === 'ready' ? <span className="kds-badge is-ready">READY</span> : null}
            {line.modifier ? <span className="kds-modifier">{line.modifier}</span> : null}
          </li>
        ))}
        {cancelledLines.map((line) => (
          <li key={line.id} className="kds-item is-cancelled">
            <span className="kds-qty">{line.quantity}×</span>
            <span className="kds-item-name">{line.name}</span>
            <span className="kds-badge is-cancelled">CANCEL</span>
            {line.cancelReason ? <span className="kds-modifier">{line.cancelReason}</span> : null}
          </li>
        ))}
      </ul>

      {readyAgo !== null ? <p className="kds-ready-ago">Ready {readyAgo} min ago</p> : null}

      <div className="kds-card-foot">
        {forward ? (
          <button
            type="button"
            className={`kds-action is-${column}`}
            disabled={busy}
            onClick={() => onAdvance(ticket.orderId, forward)}
          >
            {forwardLabel}
          </button>
        ) : null}
        {undoVisible ? (
          <button
            type="button"
            className="kds-undo"
            disabled={busy}
            onClick={() => onAdvance(ticket.orderId, 'undo')}
          >
            Undo
          </button>
        ) : null}
      </div>
    </article>
  )
}

export function KitchenPage({ token, warnMinutes, lateMinutes }: KitchenPageProps) {
  const beep = useKitchenBeep()
  const [tickets, setTickets] = useState<KitchenTicketRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [station, setStation] = useState<string | null>(null)
  const [orderType, setOrderType] = useState<string | null>(null)
  const [busyOrder, setBusyOrder] = useState<number | null>(null)
  const [undoUntil, setUndoUntil] = useState<Map<number, number>>(new Map())
  const [servedUndo, setServedUndo] = useState<{ orderId: number; until: number } | null>(null)
  const [pendingMarks, setPendingMarks] = useState<Map<number, Set<number>>>(new Map())
  const [soldOutOpen, setSoldOutOpen] = useState(false)
  const [menuItems, setMenuItems] = useState<MenuProduct[] | null>(null)
  const [menuQuery, setMenuQuery] = useState('')
  const [soldOutBusy, setSoldOutBusy] = useState<number | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(() => document.fullscreenElement !== null)
  const seenTickets = useRef<Set<number>>(new Set())
  const seenLines = useRef<Map<number, Set<number>>>(new Map())
  const noticeTimer = useRef(0)

  const flashNotice = useCallback((message: string) => {
    setNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000)
  }, [])

  const applyBoard = useCallback(
    (board: KitchenTicketRecord[]) => {
      const nowMs = Date.now()
      setTickets(board)
      setNow(nowMs)

      setPendingMarks((current) => {
        const next = new Map(current)
        for (const ticket of board) {
          const previous = seenLines.current.get(ticket.orderId)
          if (previous) {
            const marks = new Set(next.get(ticket.orderId) ?? [])
            for (const line of ticket.lines) {
              if (!previous.has(line.id)) marks.add(line.id)
            }
            if (marks.size > 0) next.set(ticket.orderId, marks)
          }
          seenLines.current.set(
            ticket.orderId,
            new Set(ticket.lines.map((line) => line.id)),
          )
        }
        return next
      })

      const firstLoad = seenTickets.current.size === 0
      const fresh = newTicketIds(seenTickets.current, board)
      for (const ticket of board) seenTickets.current.add(ticket.orderId)
      if (!firstLoad && fresh.length > 0) beep()
      setError(null)
    },
    [beep],
  )

  const load = useCallback(async () => {
    const board = unwrap(await getElectronApi().kitchen.board(token ?? ''))
    applyBoard(board)
  }, [token, applyBoard])

  useEffect(() => {
    let active = true
    let timer = 0
    const poll = async () => {
      try {
        await load()
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Kitchen display disconnected.')
        }
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), POLL_MS)
      }
    }
    void poll()
    return () => {
      active = false
      window.clearTimeout(timer)
      window.clearTimeout(noticeTimer.current)
    }
  }, [load])

  const advance = async (
    orderId: number,
    action: 'start' | 'ready' | 'served' | 'undo',
  ) => {
    if (busyOrder !== null) return
    setBusyOrder(orderId)
    try {
      unwrap(await getElectronApi().kitchen.advance(token ?? '', orderId, action))
      setPendingMarks((current) => {
        const next = new Map(current)
        next.delete(orderId)
        return next
      })
      if (action !== 'undo') {
        setUndoUntil((current) => new Map(current).set(orderId, Date.now() + UNDO_MS))
      } else {
        setUndoUntil((current) => {
          const next = new Map(current)
          next.delete(orderId)
          return next
        })
      }
      if (action === 'served') setServedUndo({ orderId, until: Date.now() + UNDO_MS })
      if (action === 'undo') setServedUndo(null)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the ticket.')
    } finally {
      setBusyOrder(null)
    }
  }

  const openSoldOut = async () => {
    setSoldOutOpen(true)
    setMenuQuery('')
    if (menuItems !== null) return
    try {
      setMenuItems(unwrap(await getElectronApi().menu.products(token ?? '')))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the menu.')
    }
  }

  const toggleSoldOut = async (product: MenuProduct) => {
    setSoldOutBusy(product.id)
    try {
      const updated = unwrap(
        await getElectronApi().menu.setSoldOut(token ?? '', product.id, !product.isSoldOut),
      )
      setMenuItems((current) =>
        (current ?? []).map((item) => (item.id === updated.id ? updated : item)),
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to change availability.')
    } finally {
      setSoldOutBusy(null)
    }
  }

  const handleItemLongPress = async (line: KitchenLineRecord) => {
    try {
      const items =
        menuItems ?? unwrap(await getElectronApi().menu.products(token ?? ''))
      if (menuItems === null) setMenuItems(items)
      const product = items.find(
        (item) => item.name.toLowerCase() === line.name.toLowerCase(),
      )
      if (!product) {
        flashNotice(`No menu item matches "${line.name}".`)
        return
      }
      if (!window.confirm(`Mark "${product.name}" sold out?`)) return
      unwrap(await getElectronApi().menu.setSoldOut(token ?? '', product.id, true))
      setMenuItems((current) =>
        (current ?? []).map((item) =>
          item.id === product.id ? { ...item, isSoldOut: true } : item,
        ),
      )
      flashNotice(`${product.name} marked sold out.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to change availability.')
    }
  }

  const stations = stationsOnBoard(tickets ?? [])
  const visible = useMemo(
    () => filterTickets(tickets ?? [], { station, orderType }),
    [tickets, station, orderType],
  )
  const board = useMemo(
    () => buildKitchenBoard(visible, { warnMinutes, lateMinutes }, now),
    [visible, warnMinutes, lateMinutes, now],
  )

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      flashNotice('Full screen is not available on this device.')
    }
  }

  const clock = new Date(now)

  return (
    <div className="kds-page">
      <header className="kds-page-header">
        <div>
          <span className="kds-page-eyebrow">Operations</span>
          <h1>Kitchen Display</h1>
          <span className="kds-page-subtitle">
            Live tickets by station, oldest first.
            {tickets ? ` ${tickets.length} open.` : ''}
          </span>
        </div>
        <div className="kds-page-actions">
          <span className={`kds-connection${error ? ' is-offline' : ''}`}>
            {error ? 'Disconnected' : 'Live'}
          </span>
          <span className="kds-clock">
            {clock.toLocaleDateString()} ·{' '}
            {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button
            type="button"
            className="kds-toolbar-button"
            onClick={() => void toggleFullscreen()}
          >
            {isFullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
      </header>

      <div className="kds-toolbar">
        <div className="kds-filter-group" role="group" aria-label="Order type">
          <button
            type="button"
            className={orderType === null ? 'is-active' : ''}
            aria-pressed={orderType === null}
            onClick={() => setOrderType(null)}
          >
            All
          </button>
          {ORDER_TYPES.map((type) => (
            <button
              key={type.key}
              type="button"
              className={orderType === type.key ? 'is-active' : ''}
              aria-pressed={orderType === type.key}
              onClick={() => setOrderType(type.key)}
            >
              {type.label}
            </button>
          ))}
        </div>
        <div className="kds-filter-group" role="group" aria-label="Station">
          <button
            type="button"
            className={station === null ? 'is-active' : ''}
            aria-pressed={station === null}
            onClick={() => setStation(null)}
          >
            All stations
          </button>
          {stations.map((item) => (
            <button
              key={item}
              type="button"
              className={station === item ? 'is-active' : ''}
              aria-pressed={station === item}
              onClick={() => setStation(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <button type="button" className="kds-soldout-button" onClick={() => void openSoldOut()}>
          Menu sold out
        </button>
      </div>

      {error ? (
        <div className="kds-offline-banner" role="alert">
          <strong>Kitchen display disconnected</strong>
          <span>{error}. Retrying every 2 seconds.</span>
        </div>
      ) : null}

      {notice ? <div className="kds-notice-bar" role="status">{notice}</div> : null}

      <main className="kds-board">
        {COLUMNS.map(({ key, label }) => (
          <section key={key} className={`kds-column kds-column-${key}`} aria-label={label}>
            <header className="kds-column-head">
              <h2>
                <span className="kds-column-dot" />
                {label}
              </h2>
              <span>{board[key].length}</span>
            </header>
            <div className="kds-column-body">
              {board[key].map((view) => (
                <TicketCard
                  key={view.ticket.orderId}
                  view={view}
                  markedLineIds={pendingMarks.get(view.ticket.orderId) ?? new Set()}
                  busy={busyOrder === view.ticket.orderId}
                  undoVisible={(undoUntil.get(view.ticket.orderId) ?? 0) > now}
                  now={now}
                  onAdvance={(orderId, action) => void advance(orderId, action)}
                  onLongPressItem={(line) => void handleItemLongPress(line)}
                />
              ))}
              {board[key].length === 0 ? (
                <p className="kds-empty">No {label.toLowerCase()} tickets</p>
              ) : null}
            </div>
            {key === 'new' ? (
              <footer className="kds-column-foot">
                Average wait to start: <strong>{averageWaitMinutes(board.new)} min</strong>
              </footer>
            ) : null}
          </section>
        ))}
      </main>

      {servedUndo && servedUndo.until > now ? (
        <div className="kds-undo-toast" role="status">
          <span>Ticket handed over.</span>
          <button type="button" onClick={() => void advance(servedUndo.orderId, 'undo')}>
            Undo
          </button>
        </div>
      ) : null}

      {soldOutOpen ? (
        <div className="kds-overlay" role="dialog" aria-modal="true" aria-label="Menu availability">
          <div className="kds-overlay-card">
            <header className="kds-overlay-head">
              <h2>Menu availability</h2>
              <button type="button" onClick={() => setSoldOutOpen(false)}>
                Close
              </button>
            </header>
            <input
              className="kds-overlay-search"
              value={menuQuery}
              onChange={(event) => setMenuQuery(event.target.value)}
              placeholder="Search menu item..."
              autoFocus
            />
            <div className="kds-soldout-list">
              {menuItems === null ? <p className="kds-empty">Loading menu...</p> : null}
              {(menuItems ?? [])
                .filter((item) => item.name.toLowerCase().includes(menuQuery.trim().toLowerCase()))
                .map((item) => (
                  <div key={item.id} className="kds-soldout-row">
                    <span className="kds-soldout-name">
                      {item.name}
                      {item.isSoldOut ? <em>Sold out</em> : null}
                    </span>
                    <button
                      type="button"
                      className={item.isSoldOut ? 'kds-soldout-toggle is-restore' : 'kds-soldout-toggle'}
                      disabled={soldOutBusy === item.id}
                      onClick={() => void toggleSoldOut(item)}
                    >
                      {soldOutBusy === item.id
                        ? 'Saving...'
                        : item.isSoldOut
                          ? 'Mark available'
                          : 'Mark sold out'}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
