// A small Excel (.xlsx) writer: plain sheets of text and numbers, no library needed. An .xlsx file is a zip of
// XML files; they are stored without compression. Text is written as text, so it can never run as a formula.

const encoder = new TextEncoder()
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes) => {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const zip = (files) => {
  const parts = []
  const directory = []
  let offset = 0
  for (const [name, text] of files) {
    const path = encoder.encode(name)
    const data = encoder.encode(text)
    const crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    ;[[0, 0x04034b50], [14, crc], [18, data.length], [22, data.length]].forEach(([at, value]) => local.setUint32(at, value, true))
    local.setUint16(4, 20, true)
    local.setUint16(12, 0x21, true)
    local.setUint16(26, path.length, true)
    const entry = new DataView(new ArrayBuffer(46))
    ;[[0, 0x02014b50], [16, crc], [20, data.length], [24, data.length], [42, offset]].forEach(([at, value]) => entry.setUint32(at, value, true))
    entry.setUint16(4, 20, true)
    entry.setUint16(6, 20, true)
    entry.setUint16(14, 0x21, true)
    entry.setUint16(28, path.length, true)
    parts.push(new Uint8Array(local.buffer), path, data)
    directory.push(new Uint8Array(entry.buffer), path)
    offset += 30 + path.length + data.length
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...directory, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0))
  all.reduce((at, part) => { out.set(part, at); return at + part.length }, 0)
  return out
}

const escape = (value) =>
  String(value ?? '')
    // Characters XML cannot hold.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const columnName = (index) => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26))

const sheetXml = (rows) => {
  const width = Math.max(1, ...rows.map((r) => r.length))
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
    const ref = `${columnName(c)}${r + 1}`
    const style = r === 0 ? ' s="1"' : ''
    return typeof value === 'number' && Number.isFinite(value)
      ? `<c r="${ref}"${style}><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escape(value)}</t></is></c>`
  }).join('')}</row>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="${width}" width="20" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`
}

// Sheet names: 31 characters at most, without \ / ? * [ ] :
const sheetName = (name) => String(name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)

// `sheets` is a list of { name, rows }, where the first row of each is its headings.
export const buildXlsx = (sheets) => {
  const ns = 'http://schemas.openxmlformats.org'
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const files = [
    ['[Content_Types].xml', `${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${escape(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${head}<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)]),
  ]
  return zip(files)
}

export const downloadXlsx = (name, sheets) => {
  const url = URL.createObjectURL(new Blob([buildXlsx(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: `${name}.xlsx` })
  link.click()
  URL.revokeObjectURL(url)
}

// ── Reading ──────────────────────────────────────────
// Gives the rows of the first sheet, as text and numbers. Dates come as Excel keeps them: a count of days.

const inflate = async (bytes) => {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV and choose that.')
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
}

const unzip = async (bytes) => {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && data.getUint32(end, true) !== 0x06054b50) end -= 1
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file.')
  const files = new Map()
  let at = data.getUint32(end + 16, true)
  for (let n = data.getUint16(end + 10, true); n > 0; n -= 1) {
    const nameLength = data.getUint16(at + 28, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    const packed = data.getUint16(at + 10, true) !== 0
    const size = data.getUint32(at + 20, true)
    const local = data.getUint32(at + 42, true)
    const start = local + 30 + data.getUint16(local + 26, true) + data.getUint16(local + 28, true)
    files.set(name, async () => {
      const part = bytes.subarray(start, start + size)
      return new TextDecoder().decode(packed ? await inflate(part) : part)
    })
    at += 46 + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true)
  }
  return files
}

const unescape = (text) => text
  .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
// The words of a cell. Hints on how to pronounce them (<rPh>) are left out.
const words = (xml) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unescape(m[1])).join('')
const attribute = (tag, name) => tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1]
const columnIndex = (ref) => [...ref.replace(/\d/g, '')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1

export const readXlsx = async (buffer) => {
  const files = await unzip(new Uint8Array(buffer))
  const read = async (name) => (files.has(name) ? files.get(name)() : '')
  const workbook = await read('xl/workbook.xml')
  const relations = await read('xl/_rels/workbook.xml.rels')
  const sheetId = attribute(workbook.match(/<(?:\w+:)?sheet\s[^>]*>/)?.[0] || '', '(?:\\w+:)?id')
  const target = [...relations.matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map((m) => m[0]).find((tag) => attribute(tag, 'Id') === sheetId)
  const path = attribute(target || '', 'Target')
  const sheet = await read(path ? (path.startsWith('/') ? path.slice(1) : `xl/${path}`) : 'xl/worksheets/sheet1.xml')
  if (!sheet) throw new Error('The first sheet of this Excel file could not be read.')
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => words(m[1]))

  const rows = []
  for (const [, rowTag, body] of sheet.matchAll(/<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const index = Number(attribute(rowTag || '', 'r') || rows.length + 1) - 1
    if (index > 100000) break
    const row = []
    for (const [, cellTag, inside = ''] of (body || '').matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attribute(cellTag || '', 'r')
      const type = attribute(cellTag || '', 't')
      const value = inside.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1]
      const cell = type === 'inlineStr' ? words(inside)
        : value === undefined ? ''
          : type === 's' ? shared[Number(value)] ?? ''
            : type === 'str' || type === 'd' ? unescape(value)
              : type === 'e' || type === 'b' ? '' : Number(value)
      row[ref ? columnIndex(ref) : row.length] = cell
    }
    rows[index] = Array.from(row, (cell) => cell ?? '')
  }
  return Array.from(rows, (row) => row || [])
}
