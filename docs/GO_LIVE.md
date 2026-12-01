# Going live: prices, reservations, advance rent, renewals and new sign-in

Do nothing here until you decide to go live. Pushing to `main` updates the live website.

## Tell people first

- **Everyone signs in again once.**
- **Phone apps:** build and publish new Android and iOS versions. An old app can still sign in, but is signed out after 15 minutes.
- **Managers** can no longer change UPI, QR or bank details.
- **Residents** can no longer upload or remove their photo and ID, also through the joining link. Your team adds them.
- **Owners** no longer have the Guest passes page. Each property needs a manager or staff member for the gate.

## Steps

1. **Back up the live database.** The free Atlas plan makes no backups of its own. With MongoDB Database Tools installed, run this on your computer, putting your live address in place of `<live address>`, and keep the folder private:

       mongodump --uri="<live address>" --out="$HOME/Documents/hostel-yard-backups/before-release"

   Check that the folder holds a `.bson` file for every collection.
2. Commit and push this branch. Vercel builds a **preview**.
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

In Vercel, open Deployments and roll back to the previous version. The old code can read the new records, but cannot save a payment made by bank transfer or from an advance, and does not know about advances, reservations or new agreements made by renewal requests. Prefer fixing forward once people have used the new features. Restore the backup only as a last resort: it removes everything entered after it was taken.
