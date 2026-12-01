# Feature plan

Approved and built on 1 Dec 2026 on the branch `feat/prices-reservations-renewals`; not committed or deployed. The tables below describe the app **before** this work. See [GO_LIVE.md](GO_LIVE.md) for release steps.

## 1. What already exists

| Item | Status | Today | Still needed |
|---|---|---|---|
| Prices and facilities | Partly | Public page has "from" rent per room type and a list of amenities | Price, deposit and facilities per property and room; booking fills price; "Ask for price"; price history; owner chooses which residents change |
| Bank details | Partly | UPI ID, account name, QR link per property | Account number, IFSC, bank name; "use for all"; copy buttons; report a bank transfer; change record |
| Online reservation | No | Public page takes enquiries only | All of it |
| Payment photo | Partly | Photo is only read for amount and transaction number, not saved | Save it privately, show to payer and allowed staff |
| Expenses | Partly | Who added it (day list), void with reason, one-month summary | "Paid to / where", edit history, wider summary, Excel, print, lock salary and referral amounts |
| Advance rent | No | | All of it |
| Agreement renewal | Partly | A new agreement starts the day after the old one; end date changes after both sign | "Renew" button that asks only the months and fills the rest |
| Extension request | No | | All of it |
| Maintenance admin | No | | All of it |

| Change to current working | Today |
|---|---|
| Only owner changes payment settings | Managers can change them too |
| Guest passes hidden from owner | Done on this Mac, not committed. Room, bed and floor are not shown yet |
| Residents only view photo, ID, agreements | Residents can upload and remove ID files. No profile picture screen |
| Signature date and time | Time shows in one place; the signature box shows date only |
| Lock-in | Built today as always equal to the agreement (not changeable) |
| Remove date of birth from booking | Booking papers ask for it; the resident form requires it |
| Sign-in | One token for 1 or 15 days; no refresh token |

| Small fix | Present? |
|---|---|
| Resident room and agreement boxes overlap | Yes, on screens about 1280 px wide. Fine on phone |
| QR picture link not saved | Yes: ignored on create and on update |
| Server says "running" when port is busy | Yes, from reading `backend/src/server.js` |
| Reports easy to find; empty month | In the menu under "Records & reports". An empty month is not explained |

## 2. Phases

One feature at a time, each with tests and a browser check on desktop and phone.

0. **Setup:** new branch (keeps today's uncommitted work), new local database with made-up data, messages in test mode.
1. **Small fixes and simple changes:** the four fixes, signature time, date of birth, lock-in, room/bed/floor on guest passes.
2. **Money settings:** owner-only payment settings, bank details, prices and facilities, change records.
3. **Money records:** payment photo, expenses and Excel, advance rent.
4. **Online reservation:** needs phases 2 and 3.
5. **Agreements and residents:** renewal, extension request, view-only documents, profile picture.
6. **Security and support:** new sign-in, maintenance admin.
7. **Finish:** all tests, build, check every role, go-live steps with a database backup. No deploy until you ask.

## 3. What changes for current users

- **Owner:** no guest pass page. Only the owner can change payment details and prices.
- **Managers:** can no longer change UPI, QR or bank details. They can replace the gate QR.
- **Residents:** cannot upload or remove ID files; can add a profile picture; can report bank transfers and ask for extensions.
- **Everyone:** signed out once when the new sign-in goes live. The phone apps need an update.
- **Existing records:** keep working. No data migration is planned; you will be told first if one is needed.
- **Messages:** new alerts appear inside the app only. Approved WhatsApp wording is not changed.
