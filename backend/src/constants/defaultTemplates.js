// Starting wording for new organisations. Owners replace it with their own text in Settings → Documents.
// Lines starting with "## " are headings; a blank line starts a new paragraph.

export const PLACEHOLDERS = {
  AGREEMENT: [
    ['agreementDate', 'Date of the agreement'],
    ['city', 'City of the property'],
    ['organizationName', 'Your business name'],
    ['ownerName', 'Owner name'],
    ['ownerPhone', 'Owner phone'],
    ['ownerAddress', 'Business address'],
    ['tenantName', 'Resident name'],
    ['relation', '"son of", "daughter of" or "child of"'],
    ['fatherName', "Resident's father / guardian"],
    ['motherName', "Resident's mother"],
    ['tenantPhone', 'Resident phone'],
    ['permanentAddress', 'Resident permanent address'],
    ['idType', 'ID type'],
    ['idLast4', 'Last 4 digits of the ID'],
    ['propertyName', 'Property name'],
    ['propertyAddress', 'Property address'],
    ['roomNumber', 'Room number'],
    ['bedNumber', 'Bed number'],
    ['roomType', 'Room sharing'],
    ['startDate', 'Start date'],
    ['endDate', 'End date'],
    ['durationMonths', 'Length in months'],
    ['monthlyRent', 'Monthly rent with words'],
    ['deposit', 'Security deposit with words'],
    ['dueDay', 'Rent due day'],
    ['lockInMonths', 'Lock-in months'],
    ['noticePeriodDays', 'Notice period days'],
    ['lateFeeRule', 'Late fee rule'],
  ],
  RESIDENT_DECLARATION: [
    ['tenantName', 'Resident name'],
    ['propertyName', 'Property name'],
    ['organizationName', 'Your business name'],
    ['dueDay', 'Rent due day'],
    ['noticePeriodDays', 'Notice period days'],
    ['lateFeeRule', 'Late fee rule'],
  ],
}

export const DEFAULT_TEMPLATES = {
  AGREEMENT: {
    title: 'Leave and License Agreement',
    body: `## LEAVE AND LICENSE AGREEMENT

(Under the Indian Contract Act, 1872 and the Transfer of Property Act, 1882)

This Leave and License Agreement is made and executed at {{city}} on {{agreementDate}}, between:

{{organizationName}}, having its registered office at {{ownerAddress}}, represented by {{ownerName}} (phone {{ownerPhone}}), hereinafter referred to as the "Licensor" (First Party),

AND

Mr./Ms. {{tenantName}}, {{relation}} {{fatherName}} (father) and {{motherName}} (mother), residing at {{permanentAddress}} (permanent address), phone {{tenantPhone}}, holding {{idType}} ending {{idLast4}}, hereinafter referred to as the "Licensee" (Second Party).

The expressions "Licensor" and "Licensee" shall include their respective legal heirs, successors, executors, administrators, and representatives.

## WHEREAS

(i) The Licensor is the owner and in possession of the property known as {{propertyName}}, {{propertyAddress}} (hereinafter referred to as the "Licensed Premises"), and has agreed to grant a leave and license to use a portion thereof to the Licensee for residential purposes only.

(ii) The Licensee has expressed interest in occupying the Licensed Premises on a leave and license basis and has requested the same.

IMPORTANT NOTE: This agreement creates only a Leave and License and does NOT create any tenancy, lease, or any interest in the property in favour of the Licensee. The Licensee shall have no right of tenancy, sub-tenancy, or any other interest in the Licensed Premises.

## NOW THIS AGREEMENT WITNESSETH AS FOLLOWS

1. The Licensor hereby grants leave and license to the Licensee to use and occupy Bed {{bedNumber}} in Room {{roomNumber}} ({{roomType}} sharing) of the Licensed Premises, for a period of {{durationMonths}} months, commencing from {{startDate}} to {{endDate}}. This agreement creates a bare license to use the premises and shall not be construed as a tenancy or lease of any nature whatsoever.

2. The monthly license fee for the Licensed Premises shall be {{monthlyRent}}, payable in advance by the Licensee to the Licensor on or before the {{dueDay}} day of each calendar month. This amount is a license fee and NOT rent.

3. The Licensee has deposited a refundable security deposit of {{deposit}}, which shall be interest-free and refundable upon expiry or termination of this agreement, subject to deductions for damages, dues, or pending charges. The security deposit shall not be adjusted against monthly license fee and must be claimed after vacating the premises.

4. In the event of inflation or economic changes, the Licensor reserves the right to increase the license fee by Rs. 1,000 to Rs. 2,000 during the license period, and the Licensee shall comply with such revision.

5. The Licensee shall maintain the Licensed Premises in good sanitary condition and adhere to all prevailing rules, bye-laws, and regulations of the Society and the local Authority.

6. The Licensee shall not sub-license, assign, or allow any third party to use or occupy the Licensed Premises, wholly or partially, during the license period.

7. No structural modifications, additions, or alterations shall be made to the Licensed Premises without prior written consent of the Licensor. Any unauthorized modification shall result in revocation of the license and forfeiture of the security deposit.

8. If the Licensee vacates the premises or leaves it unoccupied for 15 consecutive days without informing the Licensor, the Licensor shall have the right to resume possession of the Licensed Premises by appropriate legal means.

9. The Licensor or their authorized representatives shall have the right to enter the Licensed Premises at reasonable times for inspection or repairs, with prior intimation wherever practicable.

10. Upon expiry of the license period, the license fee shall be revised upward by 10% upon mutual consent, if the parties agree to renew this agreement.

11. Upon expiry of the license period, the Licensee shall immediately vacate and hand over peaceful, vacant possession of the Licensed Premises to the Licensor. The Licensee acknowledges that they have no right to holdover possession.

12. Day-to-day maintenance of the Licensed Premises shall be the responsibility of the Licensee. Expenses incurred shall not be reimbursed by the Licensor.

13. The terms and conditions herein shall bind the legal heirs, successors, administrators, and nominees of both parties.

14. The Licensor shall give a minimum of {{noticePeriodDays}} days' written notice to the Licensee for revocation of the license and resumption of the Licensed Premises.

15. If the Licensee decides not to occupy the premises after paying the security or token amount, or vacates prematurely before the lock-in period, the security deposit and token amount shall stand forfeited.

16. The Licensed Premises is a CO-LIVING PG accommodation.

17. If the Licensee wishes to visit their parental home for more than one day, prior intimation must be given to the Licensor.

18. The Licensor shall not be responsible for theft or loss of valuables belonging to the Licensee. The Licensee shall be solely responsible for their cash, jewelry, electronics, and other belongings, and is advised not to keep excessive valuables at the Licensed Premises.

19. No loud music, dance parties, or noise disturbances shall be organized at the Licensed Premises. Violations shall lead to immediate revocation of the license and forfeiture of the security deposit.

20. Renewal of the license after expiry shall be at the sole discretion of the Licensor. The Licensor may refuse renewal without assigning any reason.

21. The Licensee shall not misuse the electricity, water, or other utility connections. Any consequences arising from misuse shall be the sole responsibility of the Licensee.

22. If the Licensee fails to vacate upon expiry or revocation of the license, a compensation of Rs. 1,000 per day shall be levied as mesne profits, and the security deposit shall be forfeited. The Licensor shall have the right to resume possession forthwith.

23. LOCK-IN PERIOD: The Leave and License Agreement shall remain in force for a fixed lock-in period of {{lockInMonths}} months from the Commencement Date. During the lock-in period, the Licensee shall not terminate this Agreement or vacate the Licensed Premises without the prior written consent of the Licensor.

Early Vacation During Lock-in Period: If the Licensee voluntarily vacates, abandons, or surrenders possession of the Licensed Premises before the expiry of the lock-in period for any reason whatsoever, the Licensee shall be deemed to have committed a material breach of this Agreement. In such event:

(a) the entire Security Deposit shall stand forfeited to the Licensor as agreed liquidated damages, without prejudice to any other legal rights or remedies available to the Licensor under law or equity;

(b) the Licensee shall remain liable to pay all outstanding License Fees, electricity charges, maintenance charges, damages, and any other dues accrued up to the date the Licensor recovers vacant possession and re-licenses the premises, subject to applicable law; and

(c) the Licensee shall peacefully hand over vacant possession of the Licensed Premises along with all keys, access cards, and fixtures belonging to the Licensor, in good working condition.

24. The license fee shall be paid monthly in advance, on or before the {{dueDay}} of each month. {{lateFeeRule}}

25. On expiry or termination of the license, the Licensee shall return the Licensed Premises in the same condition as received, with all fixtures and fittings in working order. Deductions may be made from the security deposit for damages beyond normal wear and tear.

26. Any disputes arising out of or in connection with this agreement shall be subject to the exclusive jurisdiction of the courts at {{city}} only. All legal costs and expenses shall be borne by the defaulting party.

27. The Licensee shall not store hazardous, illegal, or prohibited materials at the Licensed Premises and shall conduct themselves lawfully at all times.

28. Both parties agree that the license fee agreed herein is fair and in line with prevailing market rates, considering the location, facilities, and condition of the Licensed Premises.

29. The Licensee shall not consume alcohol, drugs, or any prohibited substances inside the Licensed Premises. Violations shall result in immediate revocation of the license and legal action.

30. Misbehavior, disrespect, or uncooperative conduct towards the Licensor or staff may result in immediate revocation of the license and forfeiture of the security deposit.

31. Loss of keys, damage to premises, fixtures, or fittings, or defacement shall result in deductions from the security deposit as assessed by the Licensor.

32. The Licensee shall be solely responsible for any medical emergencies, injuries, or incidents occurring during the license period, including any resulting legal liabilities. The Licensor shall bear no responsibility for the same.

33. Both parties confirm having read, understood, and agreed to all the terms and conditions herein voluntarily, without any coercion or undue influence.

34. The Licensee shall recharge their electricity meter and pay for consumption as per meter readings, in addition to the monthly license fee.

35. This agreement shall be binding upon the legal heirs, successors, and permitted assigns of both parties.

## ADDITIONAL TERMS AND CONDITIONS

36. License Fee Payment: If occupancy commences between the 1st and 5th of the month, full month's license fee shall be payable.

37. Security Deposit Deduction: Rs. 2,000 shall be deducted from the security deposit towards documentation and agreement charges at the time of refund.

38. Maintenance Charges: An annual maintenance fee of Rs. 2,000 shall be paid by the Licensee. Non-payment shall result in deduction from the security deposit.

39. Notice Period: The Licensor may revoke this license by issuing one month's written notice. The Licensee may vacate by issuing similar notice after the expiry of the license term.

40. If the Licensee fails to pay the license fee by the 10th of the month, the Licensor reserves the right to retain the Licensee's belongings as security for the outstanding dues, in accordance with applicable law.

41. Groupism, misconduct, or incitement of other occupants against the Licensor shall lead to forfeiture of the security deposit and revocation of the license.

IN WITNESS WHEREOF, the parties hereto have executed this Leave and License Agreement on {{agreementDate}}.

This is a Leave and License Agreement and does NOT create any tenancy rights.`,
  },
  RESIDENT_DECLARATION: {
    title: 'Resident Form',
    body: `## TERMS AND CONDITIONS

1) The security amount decided and the rent amount should be paid in full on the same day of shifting into the PG.

2) Every month rent should be paid in advance by the {{dueDay}} of the month. {{lateFeeRule}}

3) If any tenant wishes to leave the PG before the agreed term for any reason then they will have to forfeit their security.

4) The security amount paid shall be refunded after 45 days of leaving the PG with a proper mail to the company informing the same exactly {{noticePeriodDays}} days before the date of vacating.

5) Without the notice, the security amount cannot be refunded.

6) Security amount shall be refunded after checking the room at the time of vacating and deducting any amount if there is any damage to the property or any pending dues.

7) Token amount paid for confirming a booking cannot be refunded in case of change of mind due to any conditions.

## DECLARATION

I, {{tenantName}}, hereby declare that I have read and agree to the above mentioned terms and conditions of {{propertyName}}, and that the information in this form is true and complete.`,
  },
}
