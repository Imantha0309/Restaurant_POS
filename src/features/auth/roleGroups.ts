import type { PinUser } from '../../types/electron-api'
import { CANONICAL_ROLE_KEYS, roleLabel } from './access'

export interface RoleGroup {
  key: string
  label: string
  users: PinUser[]
}

const ROLE_RANK = new Map(CANONICAL_ROLE_KEYS.map((key, index) => [key, index]))

/** The role that decides what screens the user can open. */
export function primaryRoleKey(user: PinUser): string {
  return user.roles.find((role) => ROLE_RANK.has(role)) ?? user.roles[0] ?? 'unassigned'
}

/** Groups PIN users by their main role, in the standard role order. */
export function groupUsersByRole(users: PinUser[]): RoleGroup[] {
  const groups = new Map<string, RoleGroup>()
  for (const user of users) {
    const key = primaryRoleKey(user)
    let group = groups.get(key)
    if (!group) {
      group = { key, label: key === 'unassigned' ? 'No role' : roleLabel(key), users: [] }
      groups.set(key, group)
    }
    group.users.push(user)
  }
  return [...groups.values()].sort(
    (a, b) =>
      (ROLE_RANK.get(a.key) ?? Number.MAX_SAFE_INTEGER) -
      (ROLE_RANK.get(b.key) ?? Number.MAX_SAFE_INTEGER),
  )
}
