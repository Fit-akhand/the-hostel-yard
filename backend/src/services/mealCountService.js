// How many to cook for. Everyone living there eats, unless they said the day before that they will not.
import Allocation from '../models/Allocation.js'
import FoodMenu, { MENU_DAYS, MENU_MEALS } from '../models/FoodMenu.js'
import MealSkip from '../models/MealSkip.js'
import Tenant from '../models/Tenant.js'
import '../models/Room.js'
import { dayRange } from '../utils/moneyDates.js'
import { addDays, todayInIndia } from '../utils/passRules.js'
import { checkPropertyAccess, createError, tenantForUser } from './access.js'

export const DAYS_AHEAD = 7
const weekday = (day) => MENU_DAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]

// The meals of one day that have dishes in the menu. A meal left empty is not cooked that day.
const mealsOn = (menu, day) => MENU_MEALS.filter((m) => menu?.meals.includes(m))
  .map((meal) => ({ meal, items: menu.entries.find((e) => e.day === weekday(day) && e.meal === meal)?.items }))
  .filter((m) => m.items)

const menuOf = (property) => FoodMenu.findOne({ property }).lean()

// Whether the resident lives there on that day.
const livesThere = (tenant, day) => tenant.status !== 'LEFT' && todayInIndia(new Date(tenant.moveInDate)) <= day &&
  !(tenant.status === 'NOTICE_PERIOD' && tenant.expectedMoveOutDate && todayInIndia(new Date(tenant.expectedMoveOutDate)) < day)

export const myMeals = async (user) => {
  const tenant = await tenantForUser(user)
  const today = todayInIndia()
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i + 1)).filter((day) => livesThere(tenant, day))
  const [menu, skips] = await Promise.all([menuOf(tenant.property), MealSkip.find({ tenant: tenant._id, day: { $in: days } }).lean()])
  const skipped = new Map(skips.map((s) => [s.day, s.meals]))
  return {
    days: days.map((day) => ({ day, meals: mealsOn(menu, day).map((m) => ({ ...m, skipped: Boolean(skipped.get(day)?.includes(m.meal)) })) }))
      .filter((d) => d.meals.length),
  }
}

export const saveMyMeals = async (user, { day, skip }) => {
  const tenant = await tenantForUser(user)
  const today = todayInIndia()
  if (day <= today) throw createError('The kitchen has already been told for this day. You can change meals from tomorrow on.', 409)
  if (day > addDays(today, DAYS_AHEAD) || !livesThere(tenant, day)) throw createError(`You can tell us up to ${DAYS_AHEAD} days ahead.`)
  const served = mealsOn(await menuOf(tenant.property), day).map((m) => m.meal)
  const meals = served.filter((m) => skip.includes(m))
  if (meals.length) {
    await MealSkip.updateOne(
      { tenant: tenant._id, day },
      { $set: { meals, organization: tenant.organization, property: tenant.property._id } },
      { upsert: true, runValidators: true }
    )
  } else await MealSkip.deleteOne({ tenant: tenant._id, day })
  return myMeals(user)
}

export const mealCount = async ({ user, propertyId, day = addDays(todayInIndia(), 1) }) => {
  await checkPropertyAccess({ user, propertyId })
  const menu = await menuOf(propertyId)
  const [people, skips] = await Promise.all([
    Tenant.find({ property: propertyId, status: { $ne: 'LEFT' }, moveInDate: { $lt: dayRange(day).end } }).select('name status moveInDate expectedMoveOutDate').sort({ name: 1 }).lean(),
    MealSkip.find({ property: propertyId, day }).lean(),
  ])
  const here = people.filter((t) => livesThere(t, day))
  const skipped = new Map(skips.map((s) => [String(s.tenant), s.meals]))
  const away = here.filter((t) => skipped.has(String(t._id)))
  const rooms = away.length ? new Map((await Allocation.find({ tenant: { $in: away.map((t) => t._id) }, status: 'ACTIVE' }).select('tenant room').populate('room', 'roomNumber').lean()).map((a) => [String(a.tenant), a.room?.roomNumber])) : new Map()
  return {
    day, residents: here.length, hasMenu: Boolean(menu?.entries?.length),
    meals: mealsOn(menu, day).map((m) => {
      const not = away.filter((t) => skipped.get(String(t._id)).includes(m.meal))
      return { ...m, timing: menu.timings?.[m.meal] || '', eating: here.length - not.length, notEating: not.map((t) => ({ name: t.name, room: rooms.get(String(t._id)) || null })) }
    }),
  }
}
