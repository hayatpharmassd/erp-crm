import type { Enums } from '../../../types/database'

export const LEAVE_TYPE_LABELS: Record<Enums<'leave_type'>, string> = {
  sick: 'Sick',
  annual: 'Annual',
  compassionate: 'Compassionate',
}

export const LEAVE_STATUS_LABELS: Record<Enums<'leave_request_status'>, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
}
