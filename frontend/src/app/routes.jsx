import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthLayout, DashboardLayout, TenantLayout } from '../layouts/AppLayouts'
import { ProtectedRoute, PublicOnly, RoleRoute, StaffAppGate, SystemGate, TenantAppGate } from './guards'
import {
  AcceptTenantPage,
  ActivateAccountantPage,
  ActivateManagerPage,
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
  SetupOwnerPage,
  VerifyOwnerPage,
} from '../pages/auth/AuthPages'
import { PERMISSIONS, ROLES } from '../config/permissions'
import { PageLoading } from './PageLoading'
import { Button, Card } from '../components/ui'
import { Link } from 'react-router-dom'

// Each screen is downloaded the first time it is opened, so the app itself starts sooner.
const page = (load, name) => lazy(() => load().then((screens) => ({ default: screens[name] })))

const TenantDashboardPage = page(() => import('../pages/tenant/TenantDashboard'), 'TenantDashboardPage')
const DashboardPage = page(() => import('../pages/dashboard/DashboardPage'), 'DashboardPage')
const OrganizationPage = page(() => import('../pages/properties/PropertyPages'), 'OrganizationPage')
const ProfilePage = page(() => import('../pages/properties/PropertyPages'), 'ProfilePage')
const PropertyFormPage = page(() => import('../pages/properties/PropertyPages'), 'PropertyFormPage')
const PropertyDetailPage = page(() => import('../pages/properties/PropertyCards'), 'PropertyDetailPage')
const PropertyListPage = page(() => import('../pages/properties/PropertyCards'), 'PropertyListPage')
const BedDetailPage = page(() => import('../pages/inventory/InventoryPages'), 'BedDetailPage')
const BedFormPage = page(() => import('../pages/inventory/InventoryPages'), 'BedFormPage')
const RoomDetailPage = page(() => import('../pages/inventory/InventoryPages'), 'RoomDetailPage')
const RoomFormPage = page(() => import('../pages/inventory/InventoryPages'), 'RoomFormPage')
const RoomListPage = page(() => import('../pages/inventory/InventoryPages'), 'RoomListPage')
const AllocationCreatePage = page(() => import('../pages/people/TenantPages'), 'AllocationCreatePage')
const AllocationDetailPage = page(() => import('../pages/people/TenantPages'), 'AllocationDetailPage')
const AllocationListPage = page(() => import('../pages/people/TenantPages'), 'AllocationListPage')
const TenantDetailPage = page(() => import('../pages/people/TenantPages'), 'TenantDetailPage')
const TenantFormPage = page(() => import('../pages/people/TenantPages'), 'TenantFormPage')
const TenantListPage = page(() => import('../pages/people/TenantPages'), 'TenantListPage')
const ExpenseFormPage = page(() => import('../pages/finance/FinancePages'), 'ExpenseFormPage')
const ExpenseListPage = page(() => import('../pages/finance/FinancePages'), 'ExpenseListPage')
const PaymentDetailPage = page(() => import('../pages/finance/FinancePages'), 'PaymentDetailPage')
const PaymentListPage = page(() => import('../pages/finance/FinancePages'), 'PaymentListPage')
const RentDueDetailPage = page(() => import('../pages/finance/FinancePages'), 'RentDueDetailPage')
const RentPage = page(() => import('../pages/finance/FinancePages'), 'RentPage')
const RentPlanCreatePage = page(() => import('../pages/finance/FinancePages'), 'RentPlanCreatePage')
const PaymentSettingsPage = page(() => import('../pages/finance/PaymentSettingsPage'), 'PaymentSettingsPage')
const PricesPage = page(() => import('../pages/pricing/PricesPage'), 'PricesPage')
const PrivacyPage = page(() => import('../pages/public/LegalPages'), 'PrivacyPage')
const TermsPage = page(() => import('../pages/public/LegalPages'), 'TermsPage')
const DeletionRequestsPage = page(() => import('../pages/settings/DeletionRequestsPage'), 'DeletionRequestsPage')
const ChangeLogPage = page(() => import('../pages/settings/ChangeLogPage'), 'ChangeLogPage')
const MaintenancePage = page(() => import('../pages/settings/MaintenancePage'), 'MaintenancePage')
const ReservePage = page(() => import('../pages/public/ReservePages'), 'ReservePage')
const ReservationStatusPage = page(() => import('../pages/public/ReservePages'), 'ReservationStatusPage')
const ReservationsPage = page(() => import('../pages/bookings/ReservationsPage'), 'ReservationsPage')
const ExpenseDetailPage = page(() => import('../pages/finance/ExpenseDetailPage'), 'ExpenseDetailPage')
const AnnouncementDetailPage = page(() => import('../pages/ops/OpsPages'), 'AnnouncementDetailPage')
const AnnouncementFormPage = page(() => import('../pages/ops/OpsPages'), 'AnnouncementFormPage')
const AnnouncementListPage = page(() => import('../pages/ops/OpsPages'), 'AnnouncementListPage')
const ComplaintDetailPage = page(() => import('../pages/ops/ComplaintPages'), 'ComplaintDetailPage')
const ComplaintFormPage = page(() => import('../pages/ops/ComplaintPages'), 'ComplaintFormPage')
const ComplaintListPage = page(() => import('../pages/ops/ComplaintPages'), 'ComplaintListPage')
const NotificationDetailPage = page(() => import('../pages/ops/OpsPages'), 'NotificationDetailPage')
const NotificationPage = page(() => import('../pages/ops/OpsPages'), 'NotificationPage')
const AccountsHomePage = page(() => import('../pages/accounts/AccountsPages'), 'AccountsHomePage')
const AccountExpensesPage = page(() => import('../pages/accounts/AccountsPages'), 'AccountExpensesPage')
const AccountExpensePage = page(() => import('../pages/accounts/AccountsPages'), 'AccountExpensePage')
const AccountCashPage = page(() => import('../pages/accounts/AccountsPages'), 'AccountCashPage')
const AccountCashPersonPage = page(() => import('../pages/accounts/AccountsPages'), 'AccountCashPersonPage')
const AccountQuestionsPage = page(() => import('../pages/accounts/AccountsPages'), 'AccountQuestionsPage')
const AccountBankPage = page(() => import('../pages/accounts/BankPages'), 'AccountBankPage')
const AccountBankLinePage = page(() => import('../pages/accounts/BankPages'), 'AccountBankLinePage')
const AccountMonthPage = page(() => import('../pages/accounts/MonthPages'), 'AccountMonthPage')
const AccountMonthPropertyPage = page(() => import('../pages/accounts/MonthPages'), 'AccountMonthPropertyPage')
const AdminPage = page(() => import('../pages/admin/AdminPage'), 'AdminPage')
const AccountantsPage = page(() => import('../pages/team/AccountantsPage'), 'AccountantsPage')
const ManagerDetailPage = page(() => import('../pages/team/TeamPages'), 'ManagerDetailPage')
const ManagerInvitePage = page(() => import('../pages/team/TeamPages'), 'ManagerInvitePage')
const ManagerListPage = page(() => import('../pages/team/TeamPages'), 'ManagerListPage')
const BookingDetailPage = page(() => import('../pages/bookings/BookingPages'), 'BookingDetailPage')
const BookingFormPage = page(() => import('../pages/bookings/BookingPages'), 'BookingFormPage')
const BookingListPage = page(() => import('../pages/bookings/BookingPages'), 'BookingListPage')
const MoveInPage = page(() => import('../pages/bookings/MoveInPage'), 'MoveInPage')
const SignAgreementPage = page(() => import('../pages/signing/SignAgreementPage'), 'SignAgreementPage')
const AgreementsEndingPage = page(() => import('../pages/agreements/AgreementsEndingPage'), 'AgreementsEndingPage')
const OnboardingPage = page(() => import('../pages/onboarding/OnboardingPage'), 'OnboardingPage')
const ReportsPage = page(() => import('../pages/reports/ReportsPage'), 'ReportsPage')
const AdvancesPage = page(() => import('../pages/employees/AdvancePages'), 'AdvancesPage')
const AttendancePage = page(() => import('../pages/employees/EmployeePages'), 'AttendancePage')
const EmployeeDetailPage = page(() => import('../pages/employees/EmployeePages'), 'EmployeeDetailPage')
const EmployeeFormPage = page(() => import('../pages/employees/EmployeePages'), 'EmployeeFormPage')
const EmployeeListPage = page(() => import('../pages/employees/EmployeePages'), 'EmployeeListPage')
const PayrollPage = page(() => import('../pages/employees/PayrollPages'), 'PayrollPage')
const PayslipPage = page(() => import('../pages/employees/PayrollPages'), 'PayslipPage')
const ReconcilePage = page(() => import('../pages/finance/ReconcilePage'), 'ReconcilePage')
const ReceiptPage = page(() => import('../pages/finance/ReceiptPage'), 'ReceiptPage')
const RentRulesPage = page(() => import('../pages/settings/RentRulesPage'), 'RentRulesPage')
const DayListPage = page(() => import('../pages/day/DayPages'), 'DayListPage')
const DayPropertyPage = page(() => import('../pages/day/DayPages'), 'DayPropertyPage')
const CashPage = page(() => import('../pages/finance/CashPage'), 'CashPage')
const DepositListPage = page(() => import('../pages/people/DepositPages'), 'DepositListPage')
const SettlementPage = page(() => import('../pages/people/DepositPages'), 'SettlementPage')
const NotificationSettingsPage = page(() => import('../pages/settings/NotificationSettingsPage'), 'NotificationSettingsPage')
const TenantAnnouncementsPage = page(() => import('../pages/tenant/TenantPages'), 'TenantAnnouncementsPage')
const TenantComplaintsPage = page(() => import('../pages/ops/ComplaintPages'), 'TenantComplaintsPage')
const TenantComplaintPage = page(() => import('../pages/ops/ComplaintPages'), 'TenantComplaintPage')
const ChecklistPage = page(() => import('../pages/people/ChecklistPage'), 'ChecklistPage')
const ImportPage = page(() => import('../pages/people/ImportPage'), 'ImportPage')
const TenantNotificationsPage = page(() => import('../pages/tenant/TenantPages'), 'TenantNotificationsPage')
const TenantPaymentsPage = page(() => import('../pages/tenant/TenantPages'), 'TenantPaymentsPage')
const TenantProfilePage = page(() => import('../pages/tenant/TenantPages'), 'TenantProfilePage')
const TenantRentPage = page(() => import('../pages/tenant/TenantPages'), 'TenantRentPage')
const TenantStayPage = page(() => import('../pages/tenant/TenantPages'), 'TenantStayPage')
const GuestApprovePage = page(() => import('../pages/public/GuestPages'), 'GuestApprovePage')
const PassPage = page(() => import('../pages/public/GuestPages'), 'PassPage')
const VisitRequestPage = page(() => import('../pages/public/GuestPages'), 'VisitRequestPage')
const GatePage = page(() => import('../pages/guests/GatePage'), 'GatePage')
const ResidentGuestsPage = page(() => import('../pages/guests/ResidentGuestsPage'), 'ResidentGuestsPage')
const FoodMenuPage = page(() => import('../pages/food/FoodMenuPage'), 'FoodMenuPage')
const ResidentFoodPage = page(() => import('../pages/food/ResidentFoodPage'), 'ResidentFoodPage')
const EnquiryPage = page(() => import('../pages/leads/EnquiryPage'), 'EnquiryPage')
const ListingPage = page(() => import('../pages/leads/ListingPage'), 'ListingPage')
const StayDetailPage = page(() => import('../pages/public/StaysPages'), 'StayDetailPage')
const StaysPage = page(() => import('../pages/public/StaysPages'), 'StaysPage')
const IdCheckDonePage = page(() => import('../pages/public/IdCheckDonePage'), 'IdCheckDonePage')
const LinkDocumentPage = page(() => import('../pages/kyc/ResidentDocs'), 'LinkDocumentPage')
const LinkDocumentsPage = page(() => import('../pages/kyc/ResidentDocs'), 'LinkDocumentsPage')
const MyDocumentPage = page(() => import('../pages/kyc/ResidentDocs'), 'MyDocumentPage')
const MyDocumentsPage = page(() => import('../pages/kyc/ResidentDocs'), 'MyDocumentsPage')
const DocumentDetailPage = page(() => import('../pages/kyc/DocumentPages'), 'DocumentDetailPage')
const DocumentListPage = page(() => import('../pages/kyc/DocumentPages'), 'DocumentListPage')
const TemplatePage = page(() => import('../pages/kyc/DocumentPages'), 'TemplatePage')

function NotFound() {
  return (
    <div className="min-h-screen bg-transparent px-4 py-8 sm:px-6">
      <div className="flex min-h-[70vh] items-center justify-center">
        <Card className="w-full max-w-lg border border-line bg-card p-8 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-soft">
            <span
              className="text-2xl font-bold text-brand"
              aria-hidden="true"
            >
              404
            </span>
          </div>

          <h1 className="mt-6 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            We couldn’t find that resource.
          </h1>

          <p className="mt-3 text-sm leading-6 text-ink-600">
            The page you’re looking for may have been moved or may no longer
            be available.
          </p>

          <Link to="/dashboard">
            <Button className="mt-7 bg-brand text-white hover:bg-brand-dark">
              Go home
            </Button>
          </Link>
        </Card>
      </div>
    </div>
  )
}

export function AppRoutes() {
  return (
    <Suspense fallback={<PageLoading full />}>
      <Routes>
        <Route element={<AuthLayout />}>
          <Route element={<PublicOnly />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/setup-owner" element={<SetupOwnerPage />} />
            <Route path="/verify-owner" element={<VerifyOwnerPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
          </Route>
          <Route path="/tenant/accept-invitation" element={<AcceptTenantPage />} />
          <Route path="/manager/activate/:token" element={<ActivateManagerPage />} />
          <Route path="/accountant/activate/:token" element={<ActivateAccountantPage />} />
          <Route path="/staff/activate/:token" element={<Navigate to="/login" replace />} />
        </Route>

        {/* Opened from a link or QR code, without signing in */}
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/visit/:code" element={<VisitRequestPage />} />
        <Route path="/pass/:token" element={<PassPage />} />
        <Route path="/guest/:token" element={<GuestApprovePage />} />
        <Route path="/r/:token" element={<LinkDocumentsPage />} />
        <Route path="/r/:token/doc/:docId" element={<LinkDocumentPage />} />
        <Route path="/stays/:orgSlug" element={<StaysPage />} />
        <Route path="/id-check/done" element={<IdCheckDonePage />} />
        <Route path="/stays/:orgSlug/:slug" element={<StayDetailPage />} />
        <Route path="/stays/:orgSlug/:slug/reserve" element={<ReservePage />} />
        <Route path="/reservation/:token" element={<ReservationStatusPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<SystemGate />}>
          <Route element={<StaffAppGate />}>
            <Route element={<DashboardLayout />}>
              <Route element={<RoleRoute roles={[ROLES.PLATFORM_ADMIN]} />}>
                <Route path="/admin" element={<AdminPage />} />
              </Route>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/organization" element={<OrganizationPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER]} />}>
                <Route path="/notification-settings" element={<NotificationSettingsPage />} />
                <Route path="/rent-rules" element={<RentRulesPage />} />
                <Route path="/document-templates" element={<TemplatePage />} />
                <Route path="/public-page" element={<ListingPage />} />
                <Route path="/deposits" element={<DepositListPage />} />
                <Route path="/tenants/new" element={<TenantFormPage mode="create" />} />
              </Route>
              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} />}>
                <Route path="/end-of-day" element={<DayListPage />} />
                <Route path="/end-of-day/:propertyId" element={<DayPropertyPage />} />
                <Route path="/cash" element={<CashPage />} />
                <Route path="/cash/:userId" element={<CashPage />} />
              </Route>
              <Route element={<RoleRoute roles={[ROLES.ACCOUNTANT, ROLES.BUSINESS_OWNER, ROLES.LANDLORD]} />}>
                <Route path="/accounts" element={<AccountsHomePage />} />
                <Route path="/accounts/expenses" element={<AccountExpensesPage />} />
                <Route path="/accounts/expenses/:expenseId" element={<AccountExpensePage />} />
                <Route path="/accounts/bank" element={<AccountBankPage />} />
                <Route path="/accounts/bank/:lineId" element={<AccountBankLinePage />} />
                <Route path="/accounts/month" element={<AccountMonthPage />} />
                <Route path="/accounts/month/:propertyId" element={<AccountMonthPropertyPage />} />
                <Route path="/accounts/cash" element={<AccountCashPage />} />
                <Route path="/accounts/cash/:userId" element={<AccountCashPersonPage />} />
              </Route>
              <Route element={<RoleRoute roles={[ROLES.ACCOUNTANT, ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} />}>
                <Route path="/account-questions" element={<AccountQuestionsPage />} />
              </Route>
              <Route element={<RoleRoute permission={PERMISSIONS.VERIFY_PAYMENTS} />}>
                <Route path="/reconcile" element={<ReconcilePage />} />
              </Route>
              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_PAYMENTS} />}>
                <Route path="/receipts/:paymentId" element={<ReceiptPage />} />
              </Route>
              <Route element={<RoleRoute permission={PERMISSIONS.MANAGE_PAYROLL} />}>
                <Route path="/employees/new" element={<EmployeeFormPage mode="create" />} />
                <Route path="/advances" element={<AdvancesPage />} />
                <Route path="/payroll" element={<PayrollPage />} />
                <Route path="/payroll/:id" element={<PayslipPage />} />
              </Route>
              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_STAFF} />}>
                <Route path="/employees" element={<EmployeeListPage />} />
                <Route path="/employees/:id/edit" element={<EmployeeFormPage mode="edit" />} />
                <Route path="/employees/:id" element={<EmployeeDetailPage />} />
                <Route path="/attendance" element={<AttendancePage />} />
              </Route>
              <Route path="/notifications" element={<NotificationPage />} />
              <Route path="/notifications/:notificationId" element={<NotificationDetailPage />} />

              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} />}>
                <Route path="/properties" element={<PropertyListPage />} />
                <Route path="/properties/new" element={<PropertyFormPage mode="create" />} />
                <Route path="/properties/:propertyId" element={<PropertyDetailPage />} />
                <Route path="/properties/:propertyId/edit" element={<PropertyFormPage mode="edit" />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_ROOMS} />}>
                <Route path="/rooms" element={<RoomListPage />} />
                <Route path="/rooms/new" element={<RoomFormPage mode="create" />} />
                <Route path="/rooms/:roomId" element={<RoomDetailPage />} />
                <Route path="/rooms/:roomId/edit" element={<RoomFormPage mode="edit" />} />
                <Route path="/beds" element={<Navigate to="/rooms" replace />} />
                <Route path="/beds/new" element={<BedFormPage />} />
                <Route path="/beds/:bedId" element={<BedDetailPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_TENANTS} />}>
                <Route path="/tenants" element={<TenantListPage />} />
                <Route path="/tenants/:tenantId" element={<TenantDetailPage />} />
                <Route path="/tenants/:tenantId/edit" element={<TenantFormPage mode="edit" />} />
                <Route path="/tenants/:tenantId/settlement" element={<SettlementPage />} />
                <Route path="/tenants/:tenantId/checklist" element={<ChecklistPage />} />
                <Route path="/tenants/:tenantId/onboarding" element={<OnboardingPage />} />
                <Route path="/tenants/:tenantId/sign" element={<SignAgreementPage />} />
              </Route>

              <Route element={<RoleRoute roles={[ROLES.PROPERTY_MANAGER, ROLES.STAFF]} permission={PERMISSIONS.VIEW_TENANTS} />}>
                <Route path="/visitors" element={<GatePage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_TENANTS} />}>
                <Route path="/documents" element={<DocumentListPage />} />
                <Route path="/agreements-ending" element={<AgreementsEndingPage />} />
                <Route path="/documents/:id" element={<DocumentDetailPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.MANAGE_FOOD_MENU} />}>
                <Route path="/food-menu" element={<FoodMenuPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_ALLOCATIONS} />}>
                <Route path="/allocations" element={<AllocationListPage />} />
                <Route path="/allocations/new" element={<AllocationCreatePage />} />
                <Route path="/allocations/:allocationId" element={<AllocationDetailPage />} />
              </Route>

              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD, ROLES.PROPERTY_MANAGER]} permission={PERMISSIONS.VERIFY_PAYMENTS} />}>
                <Route path="/reservations" element={<ReservationsPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_BOOKINGS} />}>
                <Route path="/enquiries" element={<EnquiryPage />} />
                <Route path="/bookings" element={<BookingListPage />} />
                <Route path="/bookings/new" element={<BookingFormPage />} />
                <Route path="/bookings/:bookingId" element={<BookingDetailPage />} />
                <Route path="/bookings/:bookingId/move-in" element={<MoveInPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_DUES} />}>
                <Route path="/rent" element={<RentPage />} />
                <Route path="/rent/plans/new" element={<RentPlanCreatePage />} />
                <Route path="/rent/:rentDueId" element={<RentDueDetailPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_PAYMENTS} />}>
                <Route path="/payments" element={<PaymentListPage />} />
                <Route path="/payments/:paymentId" element={<PaymentDetailPage />} />
              </Route>

              <Route path="/payment-settings" element={<PaymentSettingsPage />} />
              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER, ROLES.LANDLORD]} />}>
                <Route path="/prices" element={<PricesPage />} />
                <Route path="/import" element={<ImportPage />} />
                <Route path="/change-log" element={<ChangeLogPage />} />
                <Route path="/deletion-requests" element={<DeletionRequestsPage />} />
                <Route path="/maintenance-access" element={<MaintenancePage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_EXPENSES} />}>
                <Route path="/expenses" element={<ExpenseListPage />} />
                <Route path="/expenses/new" element={<ExpenseFormPage />} />
                <Route path="/expenses/:expenseId" element={<ExpenseDetailPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_COMPLAINTS} />}>
                <Route path="/complaints" element={<ComplaintListPage />} />
                <Route path="/complaints/new" element={<ComplaintFormPage />} />
                <Route path="/complaints/:complaintId" element={<ComplaintDetailPage />} />
              </Route>

              <Route path="/announcements" element={<AnnouncementListPage />} />
              <Route path="/announcements/new" element={<AnnouncementFormPage />} />
              <Route path="/announcements/:announcementId" element={<AnnouncementDetailPage />} />

              <Route element={<RoleRoute roles={[ROLES.BUSINESS_OWNER]} />}>
                <Route path="/accountants" element={<AccountantsPage />} />
                <Route path="/managers" element={<ManagerListPage />} />
                <Route path="/managers/new" element={<ManagerInvitePage />} />
                <Route path="/managers/:id" element={<ManagerDetailPage />} />
              </Route>

              <Route element={<RoleRoute permission={PERMISSIONS.VIEW_STAFF} />}>
                <Route path="/staff" element={<Navigate to="/employees" replace />} />
                <Route path="/staff/*" element={<Navigate to="/employees" replace />} />
              </Route>

              <Route path="/reports" element={<ReportsPage />} />
            </Route>
          </Route>

          <Route element={<TenantAppGate />}>
            <Route element={<TenantLayout />}>
              <Route path="/tenant" element={<TenantDashboardPage />} />
              <Route path="/tenant/stay" element={<TenantStayPage />} />
              <Route path="/tenant/rent" element={<TenantRentPage />} />
              <Route path="/tenant/guests" element={<ResidentGuestsPage />} />
              <Route path="/tenant/food" element={<ResidentFoodPage />} />
              <Route path="/tenant/documents" element={<MyDocumentsPage />} />
              <Route path="/tenant/documents/:docId" element={<MyDocumentPage />} />
              <Route path="/tenant/payments" element={<TenantPaymentsPage />} />
              <Route path="/tenant/receipts/:paymentId" element={<ReceiptPage />} />
              <Route path="/tenant/complaints" element={<TenantComplaintsPage />} />
              <Route path="/tenant/complaints/:complaintId" element={<TenantComplaintPage />} />
              <Route path="/tenant/announcements" element={<TenantAnnouncementsPage />} />
              <Route path="/tenant/notifications" element={<TenantNotificationsPage />} />
              <Route path="/tenant/profile" element={<TenantProfilePage />} />
            </Route>
          </Route>
          </Route>
        </Route>

        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}
