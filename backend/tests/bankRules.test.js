import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { matchBank, refsIn, sortNewLines } from '../src/utils/bankRules.js'
import { dayFrom, parseCsv, refsOf, rememberWords, statementLines, statementRows, wordsOn } from '../../frontend/src/utils/bankStatement.js'
import { buildXlsx } from '../../frontend/src/utils/xlsx.js'

const line = (id, extra = {}) => ({ _id: id, day: '2027-01-05', direction: 'IN', amount: 8000, n: 0, refs: [], links: [], reason: null, ...extra })
const entry = (key, extra = {}) => ({ key, day: '2027-01-05', direction: 'IN', amount: 8000, refs: [], ...extra })
const states = (lines, entries) => Object.fromEntries([...matchBank({ lines, entries }).states].map(([k, v]) => [k, v.state]))

describe('reading a bank statement', () => {
  it('reads the ways banks write a date', () => {
    for (const text of ['05/01/27', '05-01-2027', '5 Jan 2027', '05-JAN-27', '2027-01-05 10:22:01', '05/01/2027 09:10', 46392]) assert.equal(dayFrom(text), '2027-01-05', String(text))
    for (const text of ['31/02/2027', '', 'Total', '13/13/2027', 5000]) assert.equal(dayFrom(text), null, String(text))
  })
  it('keeps transaction numbers, not mobile numbers or branch codes', () => {
    assert.deepEqual(refsOf('UPI-ASHA-9876543210@YBL-HDFC0000001-312345678901-RENT', '0000312345678901'), ['0000312345678901', '312345678901'])
    assert.deepEqual(refsOf('NEFT CR-SBIN0001234-SOMEONE-SBINN52027010512345678', ''), ['SBINN52027010512345678'])
    assert.deepEqual(refsOf('ATM CASH', '-'), [])
  })
  it('reads separate columns, totals and lines above the headings', () => {
    const csv = 'Statement of account\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n05/01/27,UPI-A-312345678901,0000312345678901,05/01/27,,"8,000.00","10,000.00"\n06/01/27,CHARGES,,06/01/27,17.70,,"9,982.30"\n,Total,,,17.70,"8,000.00",\n'
    const lines = statementLines(parseCsv(csv))
    assert.deepEqual(lines.map((l) => [l.day, l.direction, l.amount]), [['2027-01-05', 'IN', 8000], ['2027-01-06', 'OUT', 17.7]])
  })
  it('reads one amount column with a Dr/Cr mark, and does not take the balance for money', () => {
    const csv = 'Sl. No.,Transaction Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr\n1,05-01-2027,UPI/A,UPI-312345678901,8000.00,CR,9000.00,CR\n2,06-01-2027,Rent,,500.00,DR,8500.00,CR\n'
    assert.deepEqual(statementLines(parseCsv(csv)).map((l) => [l.direction, l.amount]), [['IN', 8000], ['OUT', 500]])
  })
  it('recalls what the bank wrote for the right line', () => {
    const l = { day: '2027-01-05', direction: 'IN', amount: 5 }
    rememberWords([{ ...l, refs: ['0000312345678901'], words: 'UPI-ASHA' }, { ...l, refs: ['412345678901'], words: 'UPI-RAVI' }, { ...l, refs: [], words: 'INTEREST' }])
    assert.deepEqual([wordsOn({ ...l, refs: ['312345678901'] }), wordsOn({ ...l, refs: [] }), wordsOn({ ...l, amount: 6, refs: [] })], ['UPI-ASHA', 'INTEREST', ''])
  })
  it('refuses a file it can only half read', () => {
    assert.throws(() => statementLines(parseCsv('Date,Description,Debit,Credit\n2027/45/99,Something,,500\n05/01/2027,Rent,,500\n')), /could not be read/)
    assert.throws(() => statementLines([['a', 'b']]), /headings/)
  })
  it('opens Excel, tab and web page files, and says what to do with others', async () => {
    const rows = [['Txn Date', 'Description', 'Ref No.', 'Debit', 'Credit', 'Balance'], [46392, 'UPI', '312345678901', '', 8000, 9000]]
    const text = rows.map((r) => r.join('\t')).join('\n').replace('46392', '5 Jan 2027')
    const html = `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c === 46392 ? '05/01/2027' : c}</td>`).join('')}</tr>`).join('')}</table>`
    for (const [content, name] of [[buildXlsx([{ name: 'S', rows }]), 'a.xlsx'], [text, 'b.xls'], [html, 'c.xls']]) {
      assert.deepEqual(statementLines(await statementRows(new File([content], name))), [{ day: '2027-01-05', direction: 'IN', amount: 8000, refs: ['312345678901'], words: 'UPI' }], name)
    }
    await assert.rejects(statementRows(new File(['%PDF-1.7'], 'a.pdf')), /PDF/)
    await assert.rejects(statementRows(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'a.xls')), /password/)
  })
})

describe('putting the bank and the app together', () => {
  it('reads transaction numbers in one form', () => {
    assert.deepEqual(refsIn('UTR: 000312345678901'), ['312345678901'])
    assert.deepEqual(refsIn('utr312345678901'), ['UTR312345678901', '312345678901'])
    assert.deepEqual(refsIn('000000 / 12345'), [])
    assert.deepEqual(refsIn(null), [])
  })
  it('matches by number, also when one payment was split into two entries', () => {
    const refs = ['312345678901']
    assert.deepEqual(states([line('a', { refs })], [entry('r', { amount: 5000, refs }), entry('s', { amount: 3000, refs })]), { a: 'MATCHED' })
    assert.deepEqual(states([line('a', { refs })], [entry('r', { amount: 7500, refs })]), { a: 'DIFFERENT' })
    assert.deepEqual(states([line('a', { refs })], [entry('r', { direction: 'OUT', refs })]), { a: 'MISSING' })
    assert.deepEqual(states([line('a', { refs: ['123456'] })], [entry('r', { day: '2027-02-10', refs: ['123456'] })]), { a: 'MISSING' }, 'a short number a month apart')
  })
  it('only suggests by amount and day, and uses an entry once', () => {
    const { states: found } = matchBank({ lines: [line('a')], entries: [entry('near', { day: '2027-01-07' }), entry('far', { day: '2027-01-20' }), entry('other', { amount: 8100 })] })
    assert.deepEqual([found.get('a').state, found.get('a').maybe.map((e) => e.key)], ['MISSING', ['near']])
    const refs = ['312345678901']
    assert.deepEqual(states([line('a', { refs }), line('b', { refs, n: 1 })], [entry('r', { refs })]), { a: 'MATCHED', b: 'MISSING' })
  })
  it('keeps what a person chose until the entry changes', () => {
    const chosen = line('a', { links: ['r'] })
    assert.deepEqual(states([chosen], [entry('r')]), { a: 'MATCHED' })
    const { states: found } = matchBank({ lines: [chosen], entries: [entry('r', { amount: 7000 })] })
    assert.deepEqual([found.get('a').state, found.get('a').changed], ['MISSING', true])
    assert.deepEqual(states([line('a', { reason: 'OWNER_MONEY' })], []), { a: 'EXPLAINED' })
  })
  it('does not save a line twice when files overlap', () => {
    const [x, y] = [{ day: 'd', direction: 'IN', amount: 5, refs: ['111111'] }, { day: 'd', direction: 'IN', amount: 5, refs: ['222222'] }]
    assert.deepEqual(sortNewLines([x, y], []).fresh.map((l) => l.n), [0, 1])
    const saved = [{ ...x, n: 0 }]
    const second = sortNewLines([y, x], saved) // the newest first this time
    assert.deepEqual([second.known.length, second.fresh.map((l) => [l.refs[0], l.n])], [1, [['222222', 1]]])
    assert.equal(sortNewLines([{ ...x, refs: [] }], saved).fresh.length, 0, 'the same line without its number')
    assert.equal(sortNewLines([{ ...x, refs: [] }, { ...x, refs: [] }], []).fresh.length, 2, 'twice the same amount in one day')
  })
})
