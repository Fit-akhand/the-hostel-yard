import { PERMISSIONS, ROLES } from './permissions'

export const NAV_GROUPS = [
  {
    id: 'admin',
    label: 'Admin',
    items: [
      { to: '/admin', label: 'Admin', roles: [ROLES.PLATFORM_ADMIN] },
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts',
    items: [
      { to: '/accounts', label: 'Accounts home', roles: [ROLES.ACCOUNTANT], end: true },
      { to: '/accounts/expenses', label: 'Expenses', roles: [ROLES.ACCOUNTANT] },
      { to: '/accounts/bank', label: 'Bank', roles: [ROLES.ACCOUNTANT] },
      { to: '/accounts/cash', label: 'Cash', roles: [ROLES.ACCOUNTANT] },
      { to: '/accounts/month', label: 'Month end', roles: [ROLES.ACCOUNTANT] },
      { to: '/account-questions', label: 'Questions', roles: [ROLES.ACCOUNTANT] },
    ],
  },
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', permission: PERMISSIONS.VIEW_DASHBOARD },
      { to: '/reports', label: 'Reports', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER, ROLES.STAFF] },
    ],
  },
  {
    id: 'money',
    label: 'Daily accounts',
    items: [
      { to: '/end-of-day', label: 'End of day', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/rent', label: 'Rent', permission: PERMISSIONS.VIEW_DUES },
      { to: '/payments', label: 'Payments', permission: PERMISSIONS.VIEW_PAYMENTS },
      { to: '/expenses', label: 'Expenses', permission: PERMISSIONS.VIEW_EXPENSES },
      { to: '/reconcile', label: 'Bank matching', permission: PERMISSIONS.VERIFY_PAYMENTS },
      { to: '/cash', label: 'Cash', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/deposits', label: 'Deposits', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/accounts', label: 'Accounts check', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD], end: true },
      { to: '/accounts/bank', label: 'Bank statement', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/accounts/month', label: 'Month end', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/account-questions', label: 'Account questions', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
    ],
  },
  {
    id: 'front',
    label: 'Front desk',
    items: [
      { to: '/enquiries', label: 'Enquiries', permission: PERMISSIONS.VIEW_BOOKINGS },
      { to: '/bookings', label: 'Bookings', permission: PERMISSIONS.VIEW_BOOKINGS },
      { to: '/reservations', label: 'Online reservations', permission: PERMISSIONS.VERIFY_PAYMENTS, roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/visitors', label: 'Guest passes', permission: PERMISSIONS.VIEW_TENANTS, roles: [ROLES.PROPERTY_MANAGER, ROLES.STAFF] },
    ],
  },
  {
    id: 'people',
    label: 'People',
    items: [
      { to: '/tenants', label: 'Tenants', permission: PERMISSIONS.VIEW_TENANTS },
      { to: '/managers', label: 'Managers', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/accountants', label: 'Accountants', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/employees', label: 'Employees', permission: PERMISSIONS.VIEW_STAFF },
      { to: '/attendance', label: 'Attendance', permission: PERMISSIONS.VIEW_STAFF },
      { to: '/advances', label: 'Advances', permission: PERMISSIONS.MANAGE_PAYROLL },
    ],
  },
  {
    id: 'property',
    label: 'Property',
    items: [
      { to: '/properties', label: 'Properties', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER] },
      { to: '/rooms', label: 'Rooms & Beds', permission: PERMISSIONS.VIEW_ROOMS },
      { to: '/allocations', label: 'Allocations', permission: PERMISSIONS.VIEW_ALLOCATIONS },
      { to: '/prices', label: 'Prices', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/public-page', label: 'Public page', roles: [ROLES.BUSINESS_OWNER] },
    ],
  },
  {
    id: 'living',
    label: 'Daily living',
    items: [
      { to: '/food-menu', label: 'Food menu', permission: PERMISSIONS.MANAGE_FOOD_MENU },
      { to: '/complaints', label: 'Complaints', permission: PERMISSIONS.VIEW_COMPLAINTS },
      { to: '/announcements', label: 'Announcements', permission: PERMISSIONS.SEND_ANNOUNCEMENT, alsoRoles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/notifications', label: 'Notifications' },
    ],
  },
  {
    id: 'records',
    label: 'Records',
    items: [
      { to: '/documents', label: 'Documents', permission: PERMISSIONS.VIEW_TENANTS },
      { to: '/agreements-ending', label: 'Agreements ending', permission: PERMISSIONS.VIEW_TENANTS },
    ],
  },
  {
    id: 'setup',
    label: 'Setup',
    items: [
      { to: '/payroll', label: 'Payroll', permission: PERMISSIONS.MANAGE_PAYROLL },
      { to: '/rent-rules', label: 'Rent rules', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/payment-settings', label: 'Payment settings', permission: PERMISSIONS.VIEW_PAYMENT_SETTINGS, alsoRoles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/notification-settings', label: 'Reminders & alerts', roles: [ROLES.BUSINESS_OWNER] },
      { to: '/organization', label: 'Organization', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/change-log', label: 'Change log', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/deletion-requests', label: 'Deletion requests', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/maintenance-access', label: 'Maintenance access', roles: [ROLES.BUSINESS_OWNER, ROLES.LANDLORD] },
      { to: '/profile', label: 'Profile' },
    ],
  },
]

export const TENANT_NAV = [
  { to: '/tenant', label: 'Dashboard' },
  { to: '/tenant/stay', label: 'My stay' },
  { to: '/tenant/rent', label: 'Rent' },
  { to: '/tenant/guests', label: 'Guests' },
  { to: '/tenant/food', label: 'Food menu' },
  { to: '/tenant/documents', label: 'Documents' },
  { to: '/tenant/payments', label: 'Payments' },
  { to: '/tenant/complaints', label: 'Complaints' },
  { to: '/tenant/announcements', label: 'Announcements' },
  { to: '/tenant/notifications', label: 'Notifications' },
  { to: '/tenant/profile', label: 'Profile' },
]
