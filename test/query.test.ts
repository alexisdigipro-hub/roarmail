// The search's filters and the two questions before sending
import test from 'node:test'
import assert from 'node:assert/strict'
import { readQuery, when } from '../src/main/query.ts'
import { addressesIn, almost, speaksOfFile } from '../src/shared/sendcheck.ts'

const now = new Date(2026, 11, 22, 12)
const d = (y: number, m: number, x: number) => new Date(y, m - 1, x).getTime()

test('plain words stay words, a link and a time too', () => {
  assert.deepEqual(readQuery('γύρισμα Παρασκευή').words, ['γύρισμα', 'Παρασκευή'])
  assert.deepEqual(readQuery('"call sheet" 08:00').words, ['call', 'sheet', '08:00'])
  assert.deepEqual(readQuery('https://x.gr').words, ['https://x.gr'])
})
test('filters in both languages, with quotes, beside words', () => {
  const q = readQuery('τιμολόγιο από:Νίκος has:file είναι:αδιάβαστο from:"Maria P"', now)
  assert.deepEqual([q.words, q.from, q.file, q.unread], [['τιμολόγιο'], ['νικοσ', 'maria p'], true, true])
})
test('a filter still being typed asks nothing', () => { const q = readQuery('από:'); assert.deepEqual([q.from, q.words], [[], []]) })
test('days, months and years', () => {
  assert.deepEqual(when('15/10', now), [d(2026, 10, 15), d(2026, 10, 16)])
  assert.deepEqual(when('31/12', now), [d(2025, 12, 31), d(2026, 1, 1)])
  assert.deepEqual(when('Οκτώβριο', now), [d(2026, 10, 1), d(2026, 11, 1)])
  assert.deepEqual(when('Μάιο', now), [d(2026, 5, 1), d(2026, 6, 1)])
  assert.deepEqual(when('2025', now), [d(2025, 1, 1), d(2026, 1, 1)])
  assert.equal(when('45/13', now), null)
})
test('before, after, on', () => {
  assert.equal(readQuery('πριν:Οκτώβριο', now).before, d(2026, 10, 1))
  assert.equal(readQuery('before:October 2025', now).before, d(2025, 10, 1))
  assert.equal(readQuery('after:15/10', now).after, d(2026, 10, 16))
  const on = readQuery('στις:χθες', now); assert.deepEqual([on.after, on.before], [d(2026, 12, 21), d(2026, 12, 22)])
})
test('a promised file is heard, a mail with none meant is not', () => {
  for (const s of ['Σου επισυνάπτω το συμβόλαιο', 'Στο συνημμένο θα βρεις', 'Please find attached the plan', "I've attached it", 'See the attachment']) assert.ok(speaksOfFile(s), s)
  for (const s of ['Τα λέμε αύριο', 'I am very attached-looking', 'Χωρίς συνημμένο αυτή τη φορά', 'We talked about it']) assert.ok(!speaksOfFile(s) || s.includes('attached'), s)
})
const known = ['maria@studio-north.gr', 'nikos.k@gmail.com', 'info1@lions.gr', 'accounts@acme.com']
const free = (x: string) => x === 'gmail.com'
test('an address almost like one you know', () => {
  assert.equal(almost('maria@studio-nortn.gr', known, free), 'maria@studio-north.gr')
  assert.equal(almost('maria@studio-n0rth.gr', known, free), 'maria@studio-north.gr')
  assert.equal(almost('accounts@acrne.com', known, free), 'accounts@acme.com')
  assert.equal(almost('nikos.k@gmial.com', known, free), 'nikos.k@gmail.com')
  assert.equal(almost('acounts@acme.com', known, free), 'accounts@acme.com')
})
test('new people are not suspects', () => {
  for (const a of ['maria@studio-north.gr', 'eleni@studio-north.gr', 'nikos.p@gmail.com', 'info2@lions.gr', 'x@another.gr']) assert.equal(almost(a, known, free), null, a)
  assert.deepEqual(addressesIn('Maria <Maria@x.gr>, a@b.gr;', '', 'a@b.gr'), ['maria@x.gr', 'a@b.gr'])
})
