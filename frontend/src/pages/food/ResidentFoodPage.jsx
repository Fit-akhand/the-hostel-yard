import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { residentApi } from '../../services/apis'
import { Button, EmptyState, ErrorState, PageHeader, TableSkeleton } from '../../components/ui'
import { MenuPoster } from '../../components/food/MenuPoster'
import { MealChoice } from '../../components/food/MealChoice'
import { toGrid } from '../../utils/menu'
import { printArea } from '../../utils/print'

export function ResidentFoodPage() {
  const query = useQuery({ queryKey: ['my-food-menu'], queryFn: residentApi.foodMenu })
  const menu = query.data
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Food menu" actions={menu?.entries.length ? <><Button variant="secondary" onClick={() => document.getElementById('skip-meals')?.scrollIntoView({ behavior: 'smooth' })}>Skip a meal</Button><Button variant="secondary" className="max-sm:hidden" onClick={printArea}><Printer size={16} /> Print or save</Button></> : null} />
      {query.isLoading ? <TableSkeleton rows={4} /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={query.refetch} /> : null}
      {menu && !menu.entries.length ? <EmptyState title="No menu yet" description="Your PG has not added the food menu." /> : null}
      {/* The menu first: it is what people open this page for. */}
      {menu?.entries.length ? <MenuPoster meals={menu.meals} grid={toGrid(menu.entries)} timings={menu.timings} note={menu.note} today={menu.today} propertyName={menu.propertyName} /> : null}
      {menu?.entries.length ? <div id="skip-meals" className="mt-5 scroll-mt-20"><MealChoice /></div> : null}
    </div>
  )
}
