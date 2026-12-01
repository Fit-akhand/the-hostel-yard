// Dates people read are written day/month/year, as the calendar day in India.
export const showDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null
