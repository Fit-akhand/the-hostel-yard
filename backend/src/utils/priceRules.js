// A room costs what its property costs unless the room has its own price, deposit or facilities.
const amount = (value) => (typeof value === 'number' && value >= 0 ? value : null)
const own = (room, key) => amount(room?.pricing?.[key])

export const effectivePrice = (property, room = null) => ({
  // A rent of zero is not a price.
  monthlyRent: own(room, 'monthlyRent') || amount(property?.pricing?.monthlyRent) || null,
  deposit: own(room, 'deposit') ?? amount(property?.pricing?.deposit),
  facilities: room?.facilities?.length ? room.facilities : property?.facilities || [],
})

// The lowest price of each room type, for the public page. Types with no price are left out.
export const priceByType = (property, rooms) => {
  const lowest = {}
  for (const room of rooms) {
    const { monthlyRent, deposit } = effectivePrice(property, room)
    if (monthlyRent && (!lowest[room.type] || monthlyRent < lowest[room.type].monthlyRent)) lowest[room.type] = { monthlyRent, deposit }
  }
  return lowest
}

export const cleanFacilities = (list) => [...new Set((list || []).map((a) => String(a).trim().slice(0, 40)).filter(Boolean))].slice(0, 30)
