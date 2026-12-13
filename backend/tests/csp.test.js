import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { summariseCspReport } from '../src/middlewares/securityMiddleware.js'

const root = new URL('../../', import.meta.url)
const vercel = JSON.parse(fs.readFileSync(new URL('vercel.json', root), 'utf8'))
const headerSet = vercel.headers.find((h) => h.source.includes('?!api/'))
const header = (name) => headerSet.headers.find((h) => h.key === name)?.value
const directives = (policy) => Object.fromEntries(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))

test('pages carry an enforced policy against plugins, base tag changes and framing', () => {
  const enforced = directives(header('Content-Security-Policy'))
  assert.deepEqual(enforced['object-src'], ["'none'"])
  assert.deepEqual(enforced['base-uri'], ["'self'"])
  assert.deepEqual(enforced['frame-ancestors'], ["'none'"])
})

test('the full policy is enforced and never allows inline or eval scripts', () => {
  const policy = directives(header('Content-Security-Policy'))
  assert.equal(header('Content-Security-Policy-Report-Only'), undefined, 'no second, report-only policy is left')
  assert.ok(policy['script-src'].includes("'self'"))
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'data:']) assert.ok(!policy['script-src'].includes(bad), `script-src must not allow ${bad}`)
  assert.deepEqual(policy['default-src'], ["'self'"])
  assert.ok(policy['report-uri'] && policy['report-to'])
  assert.match(header('Reporting-Endpoints'), /csp-endpoint="\/api\/csp-reports"/)
})

test('the page has no inline script, so the script policy does not break it', () => {
  const html = fs.readFileSync(new URL('frontend/index.html', root), 'utf8')
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1])
  assert.ok(scripts.length >= 1)
  for (const attrs of scripts) assert.match(attrs, /\bsrc="/, 'every script must be a file')
  assert.ok(fs.existsSync(new URL('frontend/public/theme-init.js', root)))
  assert.ok(!/\son\w+=/.test(html), 'no inline event handlers')
})

test('nothing is loaded from another website by the page itself, so there is no outside file to protect with SRI', () => {
  const html = fs.readFileSync(new URL('frontend/index.html', root), 'utf8')
  const init = fs.readFileSync(new URL('frontend/public/theme-init.js', root), 'utf8')
  assert.ok(!/(src|href)="https?:\/\//.test(html.replace(/<meta[^>]*>/g, '')), 'no outside script or stylesheet in the page')
  assert.ok(!/https?:\/\//.test(init), 'the theme script loads nothing from outside')
  const policy = directives(header('Content-Security-Policy'))
  for (const key of ['style-src', 'font-src']) assert.ok(!policy[key].some((v) => /google/.test(v)), `${key} no longer needs Google`)
})

test('the policy does not apply to the API, whose own headers stay', () => {
  assert.ok(headerSet.source.includes('?!api/'))
})

test('a policy report keeps only the kind of problem and where it came from', () => {
  const [one] = summariseCspReport({ 'csp-report': { 'effective-directive': 'script-src-elem', 'blocked-uri': 'https://evil.example/x.js?token=SECRET#frag', 'document-uri': 'https://app.example/reset-password?token=SECRET' } })
  assert.deepEqual(one, { directive: 'script-src-elem', blocked: 'https://evil.example/x.js', page: 'https://app.example/reset-password' })
  assert.ok(!JSON.stringify(one).includes('SECRET'))
  const [inline] = summariseCspReport([{ body: { effectiveDirective: 'script-src', blockedURL: 'inline', documentURL: 'not a url' } }])
  assert.deepEqual(inline, { directive: 'script-src', blocked: 'inline', page: 'other' })
  assert.equal(summariseCspReport(null).length, 0)
  assert.equal(summariseCspReport(Array.from({ length: 50 }, () => ({ body: { effectiveDirective: 'x' } }))).length, 5)
})
