import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const usePropertyStore = create(
  persist(
    (set) => ({
      currentPropertyId: '',
      setCurrentPropertyId: (id) => set({ currentPropertyId: id || '' }),
    }),
    { name: 'thy-property' }
  )
)

// The property chosen at the top of the screen ('' means all), and whether a record belongs to it.
export const useInProperty = () => {
  const propertyId = usePropertyStore((s) => s.currentPropertyId)
  const inProperty = (row) => !propertyId || String(row?.property?._id || row?.property) === propertyId
  return { propertyId, inProperty }
}
