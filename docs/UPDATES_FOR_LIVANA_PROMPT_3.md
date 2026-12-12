# Apply these newer updates to Livana Living (from The Hostel Yard, third list)

This project and The Hostel Yard grew from the same code, and many money rules are already in both. This third list
holds only what The Hostel Yard has and this project does not (checked by reading both code bases). Reply to me in
simple English or Hinglish.

## 0. Rules
- Work on a new git branch. Do not commit, push or deploy unless I ask.
- Use only the local test database and made-up data. Never touch live data. Messages stay in console/test mode.
- Do not copy The Hostel Yard's name, data, bank details, UPI IDs, keys, e-mail addresses or phone numbers into this project.
- First check each item: if this project already has it, tell me and skip it. File names are only a guide; search by what the code does.
- After each item, add or update tests and run the backend tests and `vite build`. Fix what breaks.
- Dates are shown and typed as day/month/year. All screen text is in English. Say which tests were already failing before you started.

## 1. Security headers and fonts
### 1.1 Content-Security-Policy
- In `vercel.json` add a `headers` rule for every page that is not an API call (`source: "/((?!api/).*)"`) with:
  `Reporting-Endpoints: csp-endpoint="/api/csp-reports"`, an enforced minimal `Content-Security-Policy`
  (`object-src 'none'; base-uri 'self'; frame-ancestors 'none'`) and a full `Content-Security-Policy-Report-Only`:
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src https://api.razorpay.com https://checkout.razorpay.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; report-uri /api/csp-reports; report-to csp-endpoint`
  (add this project's real payment/analytics hosts only if it uses them).
- No inline `<script>` in `frontend/index.html`: move the theme script to `frontend/public/theme-init.js` and load it with `<script src="/theme-init.js">`.
- Backend: `POST /api/csp-reports` in `app.js`, before the global JSON parser, with a rate limit (60 per minute) and its own body parser that accepts
  `application/csp-report` and `application/reports+json`. It only logs one short `[csp]` line per report (blocked URL, directive, page), never stores anything,
  and always answers 204. Add tests (`backend/tests/csp.test.js`).
- Do not make the Report-Only policy enforced yet. I will read the `[csp]` logs first.

### 1.2 Fonts and small page fixes
- Host the font ourselves with the npm package `@fontsource-variable/<font>` (import its css in `main.jsx`), and remove the Google Fonts links
  from `index.html`. The CSS font-family keeps the name the package uses (for example `"Outfit Variable"`).
- Add `frontend/public/robots.txt`, a real `<meta name="description">`, and a `<main>` landmark on the sign-in page.
- Check small grey text against the background; small text must have enough contrast (use the darker `ink-600`).

## 2. Change log
- New `models/ChangeLog.js` (organization, property, area, action text, who, when) and `services/changeLogService.js` with `recordChange({ user, area, property, action })`
  (it must never break the main action: catch its errors). Areas include `TENANT` and `RENT`.
- Record: a resident added as existing, a rent plan change, a discount or adjustment on a month, security used for rent, a shift of room.
- A page or tab to read the log (owner and managers, newest first, filter by property).

## 3. One place for the "same UTR" rule
- Create `services/transactionReferences.js` with `referenceUsedElsewhere(organization, reference, tenantId = null)`. It looks at payments, advance rent,
  security receipts and booking receipts, and ignores money that belongs to the same resident. Use it in every place that rejects a repeated transaction
  number (payments, advance rent, payment correction, Add resident, booking and move-in), so the rule is the same everywhere:
  one resident may reuse a UTR for rent, security and advance; a different resident may not.
- Add tests for both cases.

## 4. Phone screens
### 4.1 Daily accounts goes round
- On the dashboard, "Daily accounts" is one sideways row that never ends: three copies of the actions sit side by side, and when the scroll reaches the first or the last copy it
  quietly jumps one copy back, so the first action follows the last. When everything fits on the screen it is a plain row. The copies are `aria-hidden` with `tabIndex -1`.
  Each action is a tile about 148 px wide (icon and name). Use `overscroll-x-contain` and hide the scroll bar.

### 4.2 One "Add resident" button on the Tenants list
- Replace the two buttons with one "Add resident". It opens a small sheet "Who are you adding?" with two big choices: "Someone new" (goes to New booking)
  and "Someone who already lives here" (goes to Rooms: tap a vacant bed and press "Add resident"). If only one is allowed for this user, the button goes straight there.

### 4.3 Add expense in steps
- Step 1 "What was it" (property, category, type, amount), step 2 "How and when" (method, date, paid to, description), then "Last check" with a list and "Save expense".
  Use the same step bar and sticky Back / Next buttons as the other forms.

### 4.4 Empty screens say what to do
- Bookings: a "New booking" button. Enquiries: "Add enquiry". Managers: "Add manager". Also write one helpful line on every other empty list.

### 4.5 Smaller things
- Collect rent: search box first, then the list with the line "Tap a name to take the payment", and the "Check a UTR" box at the bottom.
- Demo banner on a phone: one thin line ("Live demo · Made-up data, nothing is real. · Exit demo"); the long text only from the `sm` size.
- Dates on every "last check" page are shown as dd/mm/yyyy.

## 5. Done when
- Tests pass (list any that were already failing) and `vite build` passes.
- You give me a list: item number, done or skipped (already there), and the files changed.
- You tell me what I should check by hand on a phone.
