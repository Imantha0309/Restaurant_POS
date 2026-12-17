import { useMemo, useState } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import type { AuthIdentity } from '../../types/electron-api'
import type { AppView } from '../shell/navigation'
import { parseDbTime } from '../tables/utils'
import { useCustomers, type CustomerSummary } from './hooks/useCustomers'
import './customers.css'

interface CustomersPageProps {
  token: string | null
  identity: AuthIdentity | null
  onNavigate: (view: AppView, module?: string) => void
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseDbTime(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function customerMatches(customer: CustomerSummary, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [customer.name, customer.phone, customer.email, customer.notes]
    .filter(Boolean)
    .some((field) => String(field).toLowerCase().includes(q))
}

export function CustomersPage({ token, identity, onNavigate }: CustomersPageProps) {
  const { customers, reservations, orders, loading, error, reload } = useCustomers(token)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [isAddingCustomer, setIsAddingCustomer] = useState(false)
  const [formName, setFormName] = useState('')
  const [formPhone, setFormPhone] = useState<string | null>(null)

  const filtered = useMemo(
    () => customers.filter((customer) => customerMatches(customer, query)),
    [customers, query],
  )

  const selected = useMemo(() => {
    if (filtered.length === 0) return null
    const found = filtered.find((customer) => customer.id === selectedId)
    return found ?? filtered[0]
  }, [filtered, selectedId])

  const selectedReservations = useMemo(() => {
    if (!selected) return []
    return reservations
      .filter((reservation) => reservation.customerId === selected.id)
      .sort((a, b) => b.reservationAt.localeCompare(a.reservationAt))
      .slice(0, 6)
  }, [reservations, selected])

  const selectedOrders = useMemo(() => {
    if (!selected) return []
    return orders
      .filter((order) => order.customerId === selected.id)
      .sort((a, b) => (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt))
      .slice(0, 6)
  }, [orders, selected])

  const stats = useMemo(() => {
    const withContact = customers.filter((c) => c.phone || c.email).length
    const upcoming = customers.filter((c) => c.upcomingReservationCount > 0).length
    const active = customers.filter((c) => c.orderCount > 0 || c.reservationCount > 0).length
    return { total: customers.length, withContact, upcoming, active }
  }, [customers])

  const handleAddCustomer = () => {
    setIsAddingCustomer(true)
    setFormName('')
    setFormPhone(null)
  }

  const handleCloseAddCustomer = () => {
    setIsAddingCustomer(false)
  }

  const handleCreateCustomer = async () => {
    if (!formName.trim()) {
      alert('Customer name is required.')
      return
    }
    setIsAddingCustomer(false)
    try {
      const api = window.electronAPI?.customers
      if (!api) {
        alert('Customer management API not available. Is the application running in desktop mode?')
        return
      }
      const { ok, data, error } = await api.create(token!, {
        name: formName.trim(),
        phone: formPhone ?? null,
        email: null,
        notes: null,
      })
      if (ok && data) {
        alert('Customer "' + data.name + '" added successfully!')
        reload()
      } else {
        alert('Failed to add customer: ' + (error || 'Unknown error'))
      }
    } catch (err: any) {
      alert('Error adding customer: ' + err.message)
    }
  }

  return (
    <div className="customers-page">
      <header className="customers-header">
        <div>
          <h1>Customers</h1>
          <p>
            View customer contact details and their recent reservation and order activity.
            {identity ? ` Signed in as ${identity.fullName}.` : ' Preview mode.'}
          </p>
        </div>
        <div className="customers-header-actions">
          <button type="button" className="customers-refresh" onClick={() => void reload()}>
            <AppIcon name="refresh" size={15} />
            Refresh
          </button>
        </div>
      </header>

      <section className="customers-stats" aria-label="Customer summary">
        <article className="customers-stat">
          <span>Total customers</span>
          <strong>{stats.total}</strong>
        </article>
        <article className="customers-stat">
          <span>With contact info</span>
          <strong>{stats.withContact}</strong>
        </article>
        <article className="customers-stat">
          <span>Upcoming reservations</span>
          <strong>{stats.upcoming}</strong>
        </article>
        <article className="customers-stat">
          <span>Active history</span>
          <strong>{stats.active}</strong>
        </article>
      </section>

      <div className="customers-toolbar">
        <label className="customers-search" aria-label="Search customers">
          <AppIcon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, email, or notes..."
          />
        </label>
        <div style={{ marginLeft: 10 }}>
          <button
            type="button"
            className="customers-add"
            onClick={handleAddCustomer}
            aria-label="Add customer"
          >
            <AppIcon name="add" size={16} /> Add
          </button>
        </div>
        <div className="customers-count">
          {filtered.length} customer{filtered.length === 1 ? '' : 's'}
          {query.trim() ? (
            <button type="button" className="customers-clear" onClick={() => setQuery('')} style={{ marginLeft: 10 }}>
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {isAddingCustomer && (
        <div className="customer-modal-overlay" onClick={() => handleCloseAddCustomer()}>
          <div className="customer-modal-content" onClick={e => e.stopPropagation()}>
            <h2>Add Customer</h2>
            <p>Enter customer details:</p>
            <div>
              <label>Name <span className="form-required">*</span></label>
              <input
                type="text"
                defaultValue={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Enter customer name"
                required
              />
            </div>
            <div>
              <label>Phone</label>
              <input
                type="tel"
                defaultValue={formPhone ?? ''}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="Enter customer phone (optional)"
              />
            </div>
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                onClick={handleCreateCustomer}
                className="modal-save"
                disabled={!formName.trim()}
              >
                <AppIcon name="check" size={16} /> Add
              </button>
              <button
                type="button"
                onClick={handleCloseAddCustomer}
                className="modal-cancel"
              >
                <AppIcon name="close" size={16} /> Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {error ? (
        <div className="customers-error" role="alert">
          <AppIcon name="info" size={18} />
          <strong>Could not load customers</strong>
          <span>{error}</span>
          <button type="button" className="customers-refresh" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="customers-loading" role="status">
          <AppIcon name="refresh" size={18} /> Loading customers...
        </div>
      ) : (
        <div className="customers-layout">
          <section className="customers-list" aria-label="Customer list">
            {filtered.length === 0 ? (
              <div className="customers-empty">
                <AppIcon name="users" size={20} />
                <strong>No customers found</strong>
                <span>Try a different search, or create customers from reservations/tables flows.</span>
              </div>
            ) : (
              <table className="customers-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Phone</th>
                    <th>Reservations</th>
                    <th>Orders</th>
                    <th>Last activity</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((customer) => (
                    <tr
                      key={customer.id}
                      className={`customers-row${selected?.id === customer.id ? ' is-selected' : ''}`}
                      onClick={() => setSelectedId(customer.id)}
                    >
                      <td>
                        <div className="customers-name">
                          <strong>{customer.name}</strong>
                          <span>{customer.email ?? 'No email'}</span>
                        </div>
                      </td>
                      <td>{customer.phone ?? '—'}</td>
                      <td>
                        <span className={`customers-badge${customer.upcomingReservationCount > 0 ? ' is-active' : ''}`}>
                          {customer.reservationCount}
                        </span>
                      </td>
                      <td>
                        <span className="customers-badge">{customer.orderCount}</span>
                      </td>
                      <td>{formatDate(customer.lastActivityAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <aside className="customers-detail" aria-label="Customer details">
            {!selected ? (
              <div className="customers-detail-empty">
                <AppIcon name="users" size={20} />
                <strong>Select a customer</strong>
                <span>Customer details and activity will appear here.</span>
              </div>
            ) : (
              <>
                <div className="customers-detail-header">
                  <div>
                    <h2>{selected.name}</h2>
                    <p>Customer ID #{selected.id}</p>
                  </div>
                  <button
                    type="button"
                    className="customers-refresh"
                    onClick={() => onNavigate('tables')}
                    title="Open Tables & reservations"
                  >
                    <AppIcon name="tables" size={14} /> Tables
                  </button>
                </div>

                <div className="customers-detail-grid">
                  <div className="customers-detail-field">
                    <span>Phone</span>
                    <strong>{selected.phone ?? '—'}</strong>
                  </div>
                  <div className="customers-detail-field">
                    <span>Email</span>
                    <strong>{selected.email ?? '—'}</strong>
                  </div>
                  <div className="customers-detail-field">
                    <span>Reservations</span>
                    <strong>{selected.reservationCount}</strong>
                  </div>
                  <div className="customers-detail-field">
                    <span>Orders</span>
                    <strong>{selected.orderCount}</strong>
                  </div>
                </div>

                <div className="customers-detail-field" style={{ marginBottom: 18 }}>
                  <span>Notes</span>
                  <strong>{selected.notes ?? 'No notes'}</strong>
                </div>

                <section className="customers-detail-section">
                  <h3>Recent reservations</h3>
                  <div className="customers-activity-list">
                    {selectedReservations.length === 0 ? (
                      <div className="customers-activity-item">
                        <span>No reservations</span>
                        <strong>—</strong>
                      </div>
                    ) : (
                      selectedReservations.map((reservation) => (
                        <div key={reservation.id} className="customers-activity-item">
                          <span>{formatDate(reservation.reservationAt)}</span>
                          <strong>
                            {reservation.status} · {reservation.guests} guest{reservation.guests === 1 ? '' : 's'}
                          </strong>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="customers-detail-section">
                  <h3>Recent orders</h3>
                  <div className="customers-activity-list">
                    {selectedOrders.length === 0 ? (
                      <div className="customers-activity-item">
                        <span>No orders</span>
                        <strong>—</strong>
                      </div>
                    ) : (
                      selectedOrders.map((order) => (
                        <div key={order.id} className="customers-activity-item">
                          <span>{formatDate(order.completedAt ?? order.createdAt)}</span>
                          <strong>
                            {order.orderNo} · {order.status}
                          </strong>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}