import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { pricingApi } from '../../services/apis'
import { formatINR } from '../../utils/format'

// Fills monthly rent and deposit from the price of the chosen room (or the property, before a room is chosen).
// An amount typed by hand is left alone.
export function usePriceFill({ propertyId, roomId, setForm }) {
  const query = useQuery({ queryKey: ['pricing', propertyId], queryFn: () => pricingApi.get(propertyId), enabled: Boolean(propertyId), retry: false })
  const room = query.data?.rooms.find((r) => r._id === roomId)
  const price = !query.data ? null : room ? room.price : { monthlyRent: query.data.property.monthlyRent, deposit: query.data.property.deposit }
  const filled = useRef({ monthlyRent: '', depositAmount: '' })
  const rent = price?.monthlyRent ?? ''
  const deposit = price?.deposit ?? ''

  useEffect(() => {
    if (!query.data) return
    const next = { monthlyRent: rent === '' ? '' : String(rent), depositAmount: deposit === '' ? '' : String(deposit) }
    const last = filled.current
    filled.current = next
    setForm((form) => ({
      ...form,
      ...Object.fromEntries(Object.entries(next).filter(([key]) => form[key] === '' || form[key] === last[key])),
    }))
  }, [query.data, rent, deposit, setForm])

  return price
}

export function PriceNote({ price, roomId }) {
  if (!price) return null
  return (
    <p className="-mt-2 text-xs text-ink-600" role="status">
      {price.monthlyRent
        ? `Price for this ${roomId ? 'room' : 'property'}: ${formatINR(price.monthlyRent)} a month${price.deposit != null ? `, deposit ${formatINR(price.deposit)}` : ''}. You can type a different agreed amount.`
        : `Ask for price: none is set for this ${roomId ? 'room' : 'property'}. Type the agreed amount.`}
    </p>
  )
}
