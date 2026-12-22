import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { placeKey, readDay, readMoney, readMonth, readRow } from '../src/utils/importRules.js'
import { dueByFor, timing } from '../src/utils/complaintRules.js'
import { buildXlsx, readXlsx } from '../../frontend/src/utils/xlsx.js'

describe('reading a sheet of residents', () => {
  it('reads dates the Indian way, never month first', () => {
    for (const [given, day] of [['25/12/2026', '2026-12-25'], ['5-1-26', '2026-01-05'], ['05.01.2026', '2026-01-05'], ['2026-12-05', '2026-12-05'], ['5 Jan 2026', '2026-01-05'], ['05-January-2026', '2026-01-05'], [46016, '2025-12-25'], ['46016', '2025-12-25']]) assert.equal(readDay(given), day, String(given))
    for (const wrong of ['12/25/2026', '31/02/2026', 'yesterday', '', '5 Foo 2026', '2026']) assert.equal(readDay(wrong), null, wrong)
    for (const given of ['12/2026', '2026-12', 'Dec 2026', 'december-26', '25/12/2026']) assert.equal(readMonth(given), '2026-12', given)
    assert.equal(readMonth('13/2026'), null)
  })
  it('reads money, rooms and beds as people write them', () => {
    assert.deepEqual(['₹8,500', 'Rs. 8500/-', 8500, '8500.00'].map(readMoney), [8500, 8500, 8500, 8500])
    assert.deepEqual(['8k', '-500', '8500 (1st)'].map(readMoney), [null, null, null])
    assert.equal(placeKey('Room 101 ', 'room'), placeKey(101, 'room'))
    assert.equal(placeKey('Bed A', 'bed'), 'a')
  })
  it('names every mistake of a row, and fills in what is usual', () => {
    const good = readRow({ name: ' Amit ', phone: '+91 98765-43210', gender: 'm', moveInDate: '1/11/2026', monthlyRent: '8,000', security: 5000 })
    assert.deepEqual(good, { problems: [], data: { name: 'Amit', phone: '9876543210', gender: 'MALE', moveInDate: '2026-11-01', monthlyRent: 8000, security: { amount: 5000, receivedOn: '2026-11-01', method: 'OTHER' } } })
    const bad = readRow({ name: '', phone: 12345, gender: 'x', moveInDate: '', monthlyRent: 'free', securityAgreed: 100 }).problems.join(' ')
    for (const word of ['Name', 'Mobile', 'Gender', 'Shifted on', 'Rent', 'Full security']) assert.match(bad, new RegExp(word))
  })
})

describe('Excel files', () => {
  it('reads back what the app writes', async () => {
    const rows = [['Name', 'Rent'], ['A & B <x> "q"', 8500], ['', ''], ['हिन्दी', 0]]
    assert.deepEqual(await readXlsx(buildXlsx([{ name: 'One', rows }, { name: 'Two', rows: [['no']] }]).buffer), rows)
  })
  it('reads packed files with shared text, gaps and formulas, as Excel saves them', async () => {
    const files = {
      'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="4" r:id="rId7"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Target="worksheets/sheet3.xml" Id="rId7"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><t>Ra</t></r><r><t xml:space="preserve">vi </t></r><rPh sb="0" eb="1"><t>zz</t></rPh></si></sst>',
      'xl/worksheets/sheet3.xml': '<worksheet><cols><col min="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="3" spans="1:4"><c r="A3" t="s"><v>1</v></c><c r="B3" s="2"/><c r="D3" s="1"><f>1+1</f><v>46016</v></c></row></sheetData></worksheet>',
    }
    const parts = [], directory = []
    let offset = 0
    for (const [name, text] of Object.entries(files)) {
      const data = deflateRawSync(Buffer.from(text)), path = Buffer.from(name)
      const local = Buffer.alloc(30), entry = Buffer.alloc(46)
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(path.length, 26)
      entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(path.length, 28); entry.writeUInt32LE(offset, 42)
      parts.push(local, path, data); directory.push(entry, path)
      offset += 30 + path.length + data.length
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(4, 10); end.writeUInt32LE(offset, 16)
    const zip = new Uint8Array(Buffer.concat([...parts, ...directory, end]))
    assert.deepEqual(await readXlsx(zip.buffer), [['Name'], [], ['Ravi ', '', '', 46016]])
    await assert.rejects(readXlsx(new TextEncoder().encode('just text, not a zip file at all').buffer), /not an Excel/)
  })
})

describe('time limit of a complaint', () => {
  it('counts hours from the priority and stops when it is fixed', () => {
    const createdAt = new Date('2026-12-01T00:00:00Z')
    assert.equal(dueByFor('URGENT', createdAt).toISOString(), '2026-12-01T04:00:00.000Z')
    const late = (c, now) => timing({ createdAt, priority: 'HIGH', ...c }, new Date(now)).late
    assert.equal(late({ status: 'OPEN' }, '2026-12-01T23:00:00Z'), false)
    assert.equal(late({ status: 'OPEN' }, '2026-12-02T01:00:00Z'), true)
    assert.equal(late({ status: 'CLOSED', resolvedAt: '2026-12-01T05:00:00Z' }, '2026-12-30T00:00:00Z'), false)
    assert.equal(late({ status: 'CANCELLED' }, '2026-12-30T00:00:00Z'), false)
  })
})
