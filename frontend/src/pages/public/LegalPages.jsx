import { Link } from 'react-router-dom'
import { Card } from '../../components/ui'
import { PublicShell } from './PublicShell'

const UPDATED = '22/12/2026'

function Legal({ title, intro, sections, other }) {
  return (
    <PublicShell wide>
      <Card className="p-5 sm:p-8">
        <h1 className="font-display text-3xl text-ink-950">{title}</h1>
        <p className="mt-1 text-sm text-ink-500">Last updated {UPDATED}</p>
        <p className="mt-4 max-w-2xl leading-7 text-ink-800">{intro}</p>
        {sections.map(([heading, ...lines]) => (
          <section key={heading} className="mt-6 max-w-2xl">
            <h2 className="text-lg font-semibold text-ink-950">{heading}</h2>
            <ul className="mt-2 grid list-disc gap-1.5 pl-5 leading-7 text-ink-800">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
          </section>
        ))}
        <p className="mt-8 text-sm"><Link className="text-brand underline-offset-4 hover:underline" to={other.to}>{other.label}</Link></p>
      </Card>
    </PublicShell>
  )
}

export function PrivacyPage() {
  return (
    <Legal
      title="Privacy policy"
      intro="The Hostel Yard is used to run hostels and paying guest homes. This page says what we keep about residents, visitors and people who enquire, why, and what you can ask for."
      other={{ to: '/terms', label: 'Read the terms of use' }}
      sections={[
        ['What we keep',
          'Your name, mobile number, e-mail, address, family and emergency contact, and the job or college details you give.',
          'Your photo and ID papers, used to confirm who you are and for police verification.',
          'Your room, rent, security, payments, payment screenshots, agreement and signature.',
          'Complaints, notices to leave, and the names and mobile numbers of your guests.',
          'If you enquire or reserve a bed: your contact details and what you were looking for.'],
        ['Why we keep it',
          'To give you a room, collect rent, return your security and answer your complaints.',
          'To send rent reminders, receipts and notices by WhatsApp, SMS or e-mail.',
          'To meet legal duties, such as resident verification and accounts.',
          'We do not sell your details and we show no advertisements.'],
        ['Who can see it',
          'The owner, and the managers they allow for your property.',
          'A support person the owner has allowed can look but not change anything. ID photos and bank account numbers are hidden from them.',
          'Companies that run the service for us, only for their part: website hosting, database, file storage, messages, and online payment or ID checks where the property uses them.',
          'The police or another authority, when the law requires it.'],
        ['How long we keep it',
          'While you stay with us, and afterwards for as long as accounts, the law or an open dispute need it.',
          'Technical error records are removed after 30 days. They leave out what you typed.'],
        ['What you can ask for',
          'To see your details, or have wrong ones corrected: ask the office of your property.',
          'To have your account deleted: sign in and open Profile, then Delete my account. It is done after you move out.',
          'Deleting removes your sign-in, its mobile number and e-mail, and your profile picture. Rent, payment and agreement records stay. You can ask for your ID papers to be deleted too, unless the law needs them kept.'],
        ['Keeping it safe',
          'The connection is encrypted, passwords are stored in a form nobody can read back, and ID papers open only for people allowed to see them.'],
        ['On your device',
          'We use only the cookie that keeps you signed in and small settings such as light or dark theme. There are no tracking cookies.'],
        ['Questions', 'Speak to the office of the property where you stay or enquired.'],
      ]}
    />
  )
}

export function TermsPage() {
  return (
    <Legal
      title="Terms of use"
      intro="These terms are for using The Hostel Yard website and apps. Your stay itself follows the agreement you sign with the property."
      other={{ to: '/privacy', label: 'Read the privacy policy' }}
      sections={[
        ['Your account',
          'Give correct details and keep your password to yourself. Tell the office if someone else may know it.',
          'Your account is for you only. The management can close an account that is misused.'],
        ['Rent and payments',
          'The amounts and dates in the app come from your agreement. If something looks wrong, tell the office.',
          'A payment you enter yourself counts as paid after the management has checked it.',
          'Entering a false payment or a changed screenshot is not allowed.'],
        ['Security and leaving',
          'Give your notice in the app or in writing. The notice period and the return of your security follow your agreement.'],
        ['Reserving a bed',
          'A reservation is a request. The bed is held only after the management confirms it.',
          'The property tells you its rule on returning a token amount before you pay.'],
        ['Fair use',
          'Do not upload anything unlawful, or try to open other people’s records.'],
        ['The service',
          'We try to keep the app working at all times but cannot promise it. If it is down, pay and give notice through the office.'],
        ['Law', 'Indian law applies.'],
      ]}
    />
  )
}
