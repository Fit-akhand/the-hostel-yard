# Going live: prices, reservations, advance rent, renewals and new sign-in

Do nothing here until you decide to go live. Pushing to `main` updates the live website.

**Status, 2 Dec 2026:** these features are combined with the version that is live today (`main` at `5e17739`) on the branch `release/new-features`. All 233 backend tests pass, the website builds, and the main owner and resident screens were opened locally with made-up data. Phone layout: every owner, manager, staff, resident and public screen, plus tabs and pop-ups, was checked at 360 and 320 pixels wide with very long names, e-mails and amounts, and the overlaps found were fixed. Not checked: the phone apps, a real phone camera, sending an online reservation from the public page in the browser (tests cover it), and anything on the live site.

## Tell people first

- **Everyone signs in again once.**
- **Phone apps:** build and publish new Android and iOS versions. An old app can still sign in, but is signed out after 15 minutes.
- **Managers** can no longer change UPI, QR or bank details.
- **Residents** can no longer upload or remove their booking photo and ID, also through the joining link. Your team adds them. They can still change their own profile photo.
- **Owner:** a payment made from an advance, online or from a deposit cannot be edited or removed.
- **Owners** no longer have the Guest passes page. Each property needs a manager or staff member for the gate.

## Steps

1. **Back up the live database.** The free Atlas plan makes no backups of its own. With MongoDB Database Tools installed, run this on your computer, putting your live address in place of `<live address>`, and keep the folder private:

       mongodump --uri="<live address>" --out="$HOME/Documents/hostel-yard-backups/before-release"

   Check that the folder holds a `.bson` file for every collection.
2. Commit the combined work on `release/new-features` and push that branch. Vercel builds a **preview**.
3. Check which database the preview uses (Vercel, Settings, Environment Variables, `MONGODB_URI`, Preview). If it is the live one, only look; do not add or change anything.
4. Merge into `main` when you are satisfied. No new environment variable is needed and no data migration is run. New collections and indexes are created automatically.
5. Open the live site and sign in as owner, then as a manager.

## Set up after release

1. **Payment settings:** add UPI and bank details, then "Use for all properties" if they are the same.
2. **Prices:** set each property, then rooms that differ. Resident rents change only when you tick them and confirm.
3. **Online reservation:** on "Public page", set the token amount and refund rules for each property that should take reservations.
4. **Maintenance admin (only if support needs it):**

       cd backend
       MAINTENANCE_MONGODB_URI="<live address>" node scripts/createMaintenanceAdmin.js --owner <owner e-mail> --email <support e-mail> --phone <10 digits> --name "<name>"

   Switch it off again under "Maintenance access" when the work is done.

## If something goes wrong

In Vercel, open Deployments and roll back to the previous version. The old code can read the new records, but cannot save a payment made by bank transfer or from an advance, and does not know about advances, reservations or new agreements made by renewal requests. After a roll back, do not edit or remove a payment marked as paid from an advance. Prefer fixing forward once people have used the new features. Restore the backup only as a last resort: it removes everything entered after it was taken.
