import { describe, expect, it } from 'vitest'

import {
  accessProfileFor,
  primaryRoleLabel,
  redirectTarget,
  roleLabel,
} from '../src/features/auth/access'
import { pathForView, resolveRoute } from '../src/features/shell/navigation'

describe('accessProfileFor', () => {
  it('gives each canonical role its landing screen', () => {
    expect(accessProfileFor(['cashier'])?.landing).toBe('pos')
    expect(accessProfileFor(['waiter'])?.landing).toBe('tables')
    expect(accessProfileFor(['kitchen_staff'])?.landing).toBe('kitchen')
    expect(accessProfileFor(['branch_manager'])?.landing).toBe('dashboard')
    expect(accessProfileFor(['owner'])?.landing).toBe('dashboard')
  })

  it('limits what cashier, waiter and kitchen can reach', () => {
    expect(accessProfileFor(['cashier'])?.views).not.toContain('kitchen')
    expect(accessProfileFor(['cashier'])?.views).not.toContain('inventory')
    expect(accessProfileFor(['waiter'])?.views).not.toContain('pos')
    expect(accessProfileFor(['kitchen_staff'])?.views).toEqual(['kitchen'])
  })

  it('lets the owner reach every screen', () => {
    const owner = accessProfileFor(['owner'])
    expect(owner?.views).toContain('settings')
    expect(owner?.views).toContain('staff')
    expect(owner?.views).toContain('reports')
  })

  it('returns null for a user with only an extra role', () => {
    expect(accessProfileFor(['bartender'])).toBeNull()
    expect(accessProfileFor([])).toBeNull()
    expect(primaryRoleLabel(['bartender'])).toBe('Bartender')
  })

  it('uses the first recognised role', () => {
    expect(accessProfileFor(['bartender', 'waiter'])?.roleKey).toBe('waiter')
  })
})

describe('roleLabel', () => {
  it('uses friendly names and title-cases unknown role keys', () => {
    expect(roleLabel('branch_manager')).toBe('Branch Manager')
    expect(roleLabel('kitchen_staff')).toBe('Kitchen')
    expect(roleLabel('mystery_role')).toBe('Mystery Role')
    expect(roleLabel('custom_barista')).toBe('Barista')
  })
})

describe('redirectTarget', () => {
  const cashier = accessProfileFor(['cashier'])

  it('does nothing when the screen is allowed', () => {
    expect(redirectTarget(cashier, 'pos', '/pos', '/pos')).toBeNull()
  })

  it('sends a role to its landing screen', () => {
    expect(redirectTarget(cashier, 'inventory', '/inventory', '/pos')).toBe('/pos')
  })

  it('never redirects to the path it is already on (the render-loop bug)', () => {
    expect(redirectTarget(cashier, 'inventory', '/pos', '/pos')).toBeNull()
  })

  it('does nothing without a profile', () => {
    expect(redirectTarget(null, 'dashboard', '/', '/')).toBeNull()
  })
})

const ROLES = ['owner', 'branch_manager', 'cashier', 'waiter', 'kitchen_staff']

/** Follows the guard like the app does and reports where it settles. */
function settle(role: string, startPath: string) {
  const profile = accessProfileFor([role])!
  let path = startPath
  let redirects = 0
  for (let step = 0; step < 6; step += 1) {
    const view = resolveRoute(path).view
    const target = redirectTarget(profile, view, path, pathForView(profile.landing))
    if (target === null) return { path, view, redirects }
    redirects += 1
    path = target
  }
  throw new Error(`redirect loop for ${role} at ${startPath}`)
}

describe('role routing', () => {
  it('lands every role on one of its allowed screens', () => {
    for (const role of ROLES) {
      const profile = accessProfileFor([role])!
      expect(profile.views).toContain(profile.landing)
      const result = settle(role, '/')
      expect(profile.views).toContain(result.view)
    }
  })

  it('redirects exactly once when a role opens a forbidden URL', () => {
    for (const role of ['cashier', 'waiter', 'kitchen_staff']) {
      const result = settle(role, '/inventory')
      expect(result.redirects).toBe(1)
      expect(result.path).toBe(pathForView(accessProfileFor([role])!.landing))
    }
    expect(settle('owner', '/inventory').redirects).toBe(0)
    expect(settle('branch_manager', '/inventory').redirects).toBe(0)
  })

  it('has an absolute, resolvable route for every allowed view', () => {
    for (const role of ROLES) {
      for (const view of accessProfileFor([role])!.views) {
        if (view === 'coming-soon') continue
        const path = pathForView(view)
        expect(path.startsWith('/')).toBe(true)
        expect(resolveRoute(path).view).toBe(view)
      }
    }
    expect(resolveRoute('/orders/123').view).toBe('orders')
    expect(resolveRoute('/tables/reservations').view).toBe('tables')
  })

  it('settles for unknown URLs instead of ping-ponging with the catch-all route', () => {
    for (const role of ROLES) {
      expect(() => settle(role, '/does-not-exist')).not.toThrow()
    }
  })
})
