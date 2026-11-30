# The Hostel Yard — Plan from Today to Launch

Date: 26 November 2026

## 1. Where we are today

**Built:** properties, rooms, beds, tenants, allocation, rent and late fees, UPI/cash payments, receipts, security deposits, expenses, bank matching, staff and payroll, manager/staff permissions, complaints, announcements, reminders (WhatsApp/SMS/email), resident login, KYC and police verification, e-signed agreements, food menu, public vacancy page, enquiries, guest passes, move-out notice, security limits, live web version (Vercel).

**Broken or incomplete (found during Phase 1; all fixed in code):**
- A tenant had to be created before a booking, which is the reverse of the real flow.
- A manager could not open a booking's details (code bug).
- The booking list showed a blank tenant name.
- Staff could not create bookings.
- No record of which room a lead was shown.
- Staff could not load their property list, so property dropdowns were empty for them.
- An empty date (for example no move-in date on an enquiry) was saved as 1 January 1970.
- The dashboard's net figure subtracted this month's expenses from all-time collections, and there was no day-by-day expense view.
- A manager or staff member picking one property saw the expenses of all their properties.
- WhatsApp messages were sent as free text, which WhatsApp refuses outside the 24-hour window. The app now sends approved templates; the owner still has to create them in Twilio, get them approved and paste their ids under Reminders & alerts.

**Added later:** rooms and beds can be deleted (past records are kept); PAN check and Aadhaar through DigiLocker fill the ID form once Setu keys are added on the server.

**Added after that:** tenant cards, room editing, 1-day and 15-day sign-in, and new owner, manager and resident home screens with a bottom menu on phones.

**Added after that:** manager and property cards with profiles, a new reports screen with downloads, a poster-style food menu, daily-accounts actions with quick rent collection, a regrouped menu, and a local test-data script (`backend/scripts/seedLocalDemo.mjs`).

**Suggested, awaiting a decision:** one Team section for managers, staff and employees; a "Change bed" action replacing the Allocations screen.

**Asked for, not started:** seeing Meta and Google ad leads inside the app (needs to know where the ads send people).

## 2. The main flow

```
Lead arrives -> Call / follow-up -> Visit (which room was shown, did they like it)
   -> Booking (token amount, rent, deposit, move-in date, bed held)
   -> Allocate bed and move in (one screen: the tenant is created automatically)
   -> Onboarding checklist, done on site:
        ID + photo upload -> verify -> agreement signature -> deposit ->
        first rent -> resident app invite
   -> Monthly: rent, electricity, complaints, guest passes
   -> Notice -> move-out -> deposit settlement
```

Every step records which manager or staff member did it, and when.

## 3. Phases

### Phase 1 — Lead to move-in (built and tested locally on 26 November; not yet live)
- Visit records on a lead: date, room, bed, outcome, who showed it
- Bookings section: book straight from a lead, collect the token (in parts if needed), hold the bed
- "Allocate bed and move in": tenant, bed allocation, rent plan, deposit and first payment together
- Onboarding checklist: ID, agreement (on the resident's phone or on the staff device), payments
- Lead funnel: leads -> visited -> booked -> moved in
- A reason is asked when a lead is not joining; walk-in bookings create a lead automatically
- New residents are added only through a booking (the owner can still add people who already live there)
- "Incomplete move-ins" list: missing ID, verification, agreement or payments
- Referrals: who referred them (resident or outside person), reward taken off pending rent or paid out
- Booking shows only free, soon-vacant and maintenance beds; one token amount taken off the first rent; total and UPI QR code
- Amount and UTR read from a payment photo on the device (tesseract.js); the person must still check them
- Camera capture of the person and ID while booking, with father's, mother's names and address filling the agreement
- Signing on the spot: resident, then manager; nothing is sent to the resident
- Agreement length and lock-in at booking set the move-out date; resident reminded a month before, owner and managers get monthly counts
- Rooms and beds in one floor-wise map with Add floor, Add room and Add bed
- All licence details are asked before move-in (full names, address, ID); an agreement with a blank cannot be made or signed

To run the end-to-end test, start a temporary MongoDB replica set and run:
`E2E_MONGO_URI="mongodb://127.0.0.1:27099/hy_e2e?directConnection=true" npm test` (in `backend/`; the database is emptied).

### Phase 2 — Money
- Electricity: meter reading per room and bill splitting
- Part-month rent for mid-month move-in and move-out
- Token refund or forfeit rules on cancellation
- Day book: how much cash each staff member collected and handed over
- PDF receipts and agreements, shared on WhatsApp

### Phase 3 — Data
- Excel import (preview first, then save) and export inside the app
- Real tenant phone numbers (from your sheets)
- Clean-up of data such as Sector 58: duplicates and wrong entries

### Phase 4 — Production readiness
- Hosting: Vercel's Hobby plan is for non-commercial use only, so a business needs **Pro**
- Database: Atlas does not back up free (M0) clusters. Use **Flex or M10** and test one restore
- Own domain, business email (SMTP), WhatsApp Business approval and message templates
- Error monitoring, uptime alerts, activity log
- Privacy policy, terms, data deletion process (DPDP Act), Aadhaar number masking on ID images
- Legal review of the agreement (stamp paper / registration; optionally an Aadhaar eSign provider)

### Phase 5 — Android and iOS apps
| Option | What you get | Time |
|---|---|---|
| PWA | "Add to Home Screen", no app stores | 1–2 days |
| **Capacitor (recommended)** | Play Store and App Store, same code | 2–3 weeks |
| Rewrite in React Native | Fully native app | 8–12 weeks |

Work needed for Capacitor:
- App login (cookie login is unreliable inside an iOS app; use tokens in secure storage)
- Push notifications (Android: FCM, iOS: APNs)
- Camera for ID photos, QR scanning at the gate
- PDF and Share instead of Print (browser printing does not work inside the app)
- Opening UPI apps, WhatsApp and call links, deep links
- Icon, splash screen, Android back button, offline message, account deletion request in the app

Store rules:
- Google Play: $25 once. A new **personal** account must run a closed test with 12 testers for 14 days in a row. An **organization** account (needs a D-U-N-S number) is exempt.
- Apps must target Android 16 (API level 36).
- Apple: $99 per year, built with Xcode 26 or later. An app that only wraps a website can be rejected (guideline 4.2), so camera and push features matter.

### Phase 6 — Testing
| Testing | What it checks | When |
|---|---|---|
| Unit and API | rent, late fee, deposit, booking, permissions | every change |
| End-to-end | lead -> booking -> move-in -> payment -> move-out | before every release |
| Roles and permissions | what owner, manager, staff, resident and demo users can see and do | Phases 1 and 4 |
| Money reconciliation | app totals equal Excel / bank totals | Phase 3 and UAT |
| Security | login limits, access to other people's data, file access, link expiry | Phase 4 |
| Devices | low-end Android, new Android, small and large iPhone, slow internet | Phase 5 |
| Load | 1000+ tenants, rush on the 1st of the month | Phase 4 |
| Messages | WhatsApp, email and OTP on real numbers (team only) | Phase 4 |
| Backup restore | bring the database back from a backup | before launch |
| User acceptance (owners) | run the app alongside Excel for 1–2 weeks | before launch |

### Phase 7 — Launch
- Import production data and reconcile it
- Train owners, managers and staff (one-page guide)
- Start with one property, then the rest
- Store listings: screenshots, description, privacy policy link, test login for reviewers

## 4. Estimated time

These are estimates, not fixed dates. They assume answers, sheets and accounts arrive on time.

| Work | Time |
|---|---|
| Phase 1 | built; 1–2 days for your review and fixes |
| Phase 2 | 1 week |
| Phase 3 | 3–4 days after the sheets arrive |
| Phase 4 | 1 week, plus waiting for WhatsApp approval |
| **Web version live for the owners** | **about 3–4 weeks** |
| Phase 5 apps | 2–3 weeks |
| Store review and testing | Apple: a few days to 2 weeks; Play personal account: at least 3 weeks |
| **Android and iOS both live** | **about 7–9 weeks from today** |

**Apply for the accounts now** (Play, Apple, D-U-N-S, WhatsApp Business). They take the longest.

## 5. Estimated costs (confirm on each official page at signup)
- Google Play: $25 once
- Apple Developer: $99 per year
- Vercel Pro: about $20 per month
- MongoDB Atlas Flex: about $8–30 per month
- Domain: yearly
- WhatsApp / SMS: per message
- Payment gateway: none (UPI goes straight to your bank, no commission)

## 6. Suggested additions
1. WhatsApp enquiries entering the app automatically
2. Daily follow-up list: whom to call today
3. Online booking from the public page with a UPI token
4. Staff attendance with location
5. Room inventory (mattress, keys) checked at move-out
6. Profit and loss per property
7. "Skipping this meal" button to reduce food waste
8. Complaint photos and time limits
9. Referral rewards for residents
10. Hindi language option

## 7. Needed from the owners
- [ ] Company or personal store accounts? (D-U-N-S)
- [ ] App name, logo, domain
- [ ] A separate phone number for WhatsApp Business
- [ ] Their own agreement and resident form wording (PDF)
- [ ] Current tenant sheets for all properties
- [ ] Booking token rules (refundable or not)
- [ ] Electricity billing rules (rate per unit, how to split)
- [ ] What each role may do, especially verifying money

## Sources
- [Google Play closed testing requirement](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- [Google Play target API level](https://developer.android.com/google/play/requirements/target-sdk)
- [Apple account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app)
- [Capacitor environment setup](https://capacitorjs.com/docs/getting-started/environment-setup)
- [Xcode 26 requirement](https://capawesome.io/blog/xcode-26-requirement-for-capacitor-apps/) (third-party)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) · [Vercel fair use](https://vercel.com/docs/limits/fair-use-policy)
- [Atlas backup documentation](https://mongodb.com/docs/atlas/backup-restore-cluster/)
