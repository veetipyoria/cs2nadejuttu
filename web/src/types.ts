// Data shapes come from ../../server/src/shared/types.ts (shared with the API). This file adds the
// website-only parts: display lists and colours.
import type { Click, Lineup, LineupStatus, ThrowType, UtilityType } from '../../server/src/shared/types'

export type {
  Click,
  Lineup,
  LineupStatus,
  LineupWithMeta,
  Point,
  Side,
  ThrowType,
  User,
  UtilityType,
} from '../../server/src/shared/types'
/** Maps as the website gets them from GET /api/maps (with lineup counts). */
export type { MapWithCount as CsMap } from '../../server/src/shared/types'

/** What POST /api/lineups and PATCH /api/lineups/:id accept. */
export type LineupInput = Omit<Lineup, 'id'>

export const THROWS: ThrowType[] = ['Standing', 'Jump throw', 'Running', 'Walking', 'Crouch']
export const CLICKS: Click[] = ['Left', 'Right', 'Left + Right']

export const STATUS_META: Record<LineupStatus, { label: string }> = {
  pending: { label: 'Pending' },
  published: { label: 'Published' },
  rejected: { label: 'Rejected' },
}

export const UTILITY_META: Record<UtilityType, { label: string; color: string }> = {
  smoke: { label: 'Smoke', color: '#c3ccd6' },
  flash: { label: 'Flash', color: '#f5d76e' },
  molotov: { label: 'Molotov', color: '#ff7a3d' },
  he: { label: 'HE', color: '#7fd98f' },
}
