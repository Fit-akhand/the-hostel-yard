// How many hours the team has to fix a complaint, by priority.
export const COMPLAINT_HOURS = { URGENT: 4, HIGH: 24, MEDIUM: 48, LOW: 72 }
export const OPEN_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS']

// What the team may change a complaint to. Asking for a fix again is the resident's answer, or the team's own.
export const TEAM_STEPS = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  ASSIGNED: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  IN_PROGRESS: ['RESOLVED', 'CANCELLED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
  CANCELLED: [],
}

export const dueByFor = (priority, from = new Date()) =>
  new Date(new Date(from).getTime() + (COMPLAINT_HOURS[priority] || COMPLAINT_HOURS.MEDIUM) * 3600000)

// Complaints made before the time limit existed count from the day they were made.
export const timing = (complaint, now = new Date()) => {
  const dueBy = complaint.dueBy || dueByFor(complaint.priority, complaint.createdAt)
  const end = OPEN_STATUSES.includes(complaint.status) ? now : complaint.resolvedAt
  return { dueBy, late: complaint.status !== 'CANCELLED' && Boolean(end) && new Date(end) > new Date(dueBy) }
}
