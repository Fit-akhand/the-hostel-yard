// The Hostel Yard's weekly food menu. A dash on the printed menu (no lunch on weekdays) is an empty entry.
const week = {
  MON: { BREAKFAST: 'Aloo Paratha + Fresh Curd + Hot Tea', DINNER: 'Arhar Dal + Seasonal Veg (Aloo Beans) + Roti + Rice' },
  TUE: { BREAKFAST: 'Paratha Sabji + Hot Tea', DINNER: 'Kadhi Pakoda + Yellow Dal + Jeera Rice + Roti + Chutney' },
  WED: { BREAKFAST: 'Veg Sandwich + Hot Tea', DINNER: 'Dal Makhani + Mix Veg Sabzi + Roti + Rice' },
  THU: { BREAKFAST: 'Onion Paratha + Green Chutney + Hot Tea', DINNER: 'Rajma + Kheer + Roti + Rice' },
  FRI: { BREAKFAST: 'Pav Bhaji + Hot Tea', DINNER: 'Aloo Gobhi + Yellow Dal + Roti + Rice' },
  SAT: { BREAKFAST: 'Poha + Hot Tea', LUNCH: 'Veg Pulao + Raita + Papad', DINNER: 'Seasonal Veg (Bhindi/Torai) + Mixed Dal + Roti + Rice' },
  SUN: { BREAKFAST: 'Veg Macaroni / Pasta + Hot Tea', LUNCH: 'Chole Bhature + Chutney + Salad', DINNER: 'Sunday Feast: Chicken Curry & Paneer Masala + Rice + Roti + Salad' },
}

export const STANDARD_MENU = {
  meals: ['BREAKFAST', 'LUNCH', 'DINNER'],
  entries: Object.entries(week).flatMap(([day, meals]) => Object.entries(meals).map(([meal, items]) => ({ day, meal, items }))),
}
