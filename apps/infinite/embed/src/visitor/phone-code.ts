// THE PHONE NUMBER, AS ONE FIELD: a copy of the Overblast console's `overblast-webconsole/utils/phone-code.ts`
//, byte for byte below the marker, so a person filling a form here meets the same field an
// operator meets there. It is also kept identical in `apps/infinite/embed/src/visitor/phone-code.ts` and
// `packages/web-vue/src/components/phone-code.ts`; `apps/infinite/test/embed/visitor-fields.test.ts` compares
// the two, and both against the console's when the sibling checkout is present. Change it there first.
// ── copied below ──
/**
 * THE PHONE NUMBER, AS ONE FIELD: `+351 912 345 678`, the calling code part of
 * the text, the flag following the digits, the number stored as E.164 (`+351912345678`).
 *
 *   · The leading `+` is fixed: it cannot be deleted, the caret never sits before it, and a paste
 *     without one gets one. After it, only digits and spaces.
 *   · The flag is the country the code digits resolve to, by longest prefix over the calling-code
 *     table (the ITU plan is prefix-free, so the longest prefix is the only one). `+1` is the United
 *     States unless the area code says a NANP country the table knows (`+1 242` the Bahamas), or the
 *     person picked Canada; `+7` is Russia unless the next digit says Kazakhstan. No match yet (just
 *     `+`, or `+3`): a globe.
 *   · Prefilled ONLY for a confirmed country (one the person typed or accepted, or the site stated);
 *     a time-zone guess alone prefills nothing. A number that came with its own `+` code keeps it.
 *     A code that is still the prefilled one follows the country when the country changes.
 *   · The national trunk `0` is dropped on the way to E.164 where the country dials it only at home
 *     (UK, France, Germany, …) and kept where it is part of the number (Italy, and the countries
 *     with no trunk prefix at all, like Portugal and Spain).
 *   · Validation is a soft hint (the usual national length), never a block.
 *
 * Pure: `components/PhoneInput.vue` drives the text and the caret through these, so every rule here
 * is tested without a DOM.
 */

// ── The calling-code table ──────────────────────────────────────────────────────────────────────

export interface CallingEntry {
  iso: string
  /** The country calling code, digits only. */
  code: string
  /** For a code several countries share: the national prefixes that say this one (NANP area codes). */
  area?: string[]
}

/** Every country the picker offers, one entry per country. */
export const CALLING: readonly CallingEntry[] = [
  ['AF', '93'], ['AL', '355'], ['DZ', '213'], ['AS', '1', '684'], ['AD', '376'], ['AO', '244'], ['AI', '1', '264'],
  ['AG', '1', '268'], ['AR', '54'], ['AM', '374'], ['AW', '297'], ['AU', '61'], ['AT', '43'], ['AZ', '994'],
  ['BS', '1', '242'], ['BH', '973'], ['BD', '880'], ['BB', '1', '246'], ['BY', '375'], ['BE', '32'], ['BZ', '501'],
  ['BJ', '229'], ['BM', '1', '441'], ['BT', '975'], ['BO', '591'], ['BA', '387'], ['BW', '267'], ['BR', '55'],
  ['VG', '1', '284'], ['BN', '673'], ['BG', '359'], ['BF', '226'], ['BI', '257'], ['KH', '855'], ['CM', '237'],
  ['CA', '1'], ['CV', '238'], ['KY', '1', '345'], ['CF', '236'], ['TD', '235'], ['CL', '56'], ['CN', '86'],
  ['CO', '57'], ['KM', '269'], ['CG', '242'], ['CD', '243'], ['CK', '682'], ['CR', '506'], ['CI', '225'],
  ['HR', '385'], ['CU', '53'], ['CW', '599'], ['CY', '357'], ['CZ', '420'], ['DK', '45'], ['DJ', '253'],
  ['DM', '1', '767'], ['DO', '1', '809,829,849'], ['EC', '593'], ['EG', '20'], ['SV', '503'], ['GQ', '240'],
  ['ER', '291'], ['EE', '372'], ['SZ', '268'], ['ET', '251'], ['FK', '500'], ['FO', '298'], ['FJ', '679'],
  ['FI', '358'], ['FR', '33'], ['GF', '594'], ['PF', '689'], ['GA', '241'], ['GM', '220'], ['GE', '995'],
  ['DE', '49'], ['GH', '233'], ['GI', '350'], ['GR', '30'], ['GL', '299'], ['GD', '1', '473'], ['GP', '590'],
  ['GU', '1', '671'], ['GT', '502'], ['GG', '44'], ['GN', '224'], ['GW', '245'], ['GY', '592'], ['HT', '509'],
  ['HN', '504'], ['HK', '852'], ['HU', '36'], ['IS', '354'], ['IN', '91'], ['ID', '62'], ['IR', '98'],
  ['IQ', '964'], ['IE', '353'], ['IM', '44'], ['IL', '972'], ['IT', '39'], ['JM', '1', '876,658'], ['JP', '81'],
  ['JE', '44'], ['JO', '962'], ['KZ', '7', '6,7'], ['KE', '254'], ['KI', '686'], ['XK', '383'], ['KW', '965'],
  ['KG', '996'], ['LA', '856'], ['LV', '371'], ['LB', '961'], ['LS', '266'], ['LR', '231'], ['LY', '218'],
  ['LI', '423'], ['LT', '370'], ['LU', '352'], ['MO', '853'], ['MG', '261'], ['MW', '265'], ['MY', '60'],
  ['MV', '960'], ['ML', '223'], ['MT', '356'], ['MH', '692'], ['MQ', '596'], ['MR', '222'], ['MU', '230'],
  ['YT', '262'], ['MX', '52'], ['FM', '691'], ['MD', '373'], ['MC', '377'], ['MN', '976'], ['ME', '382'],
  ['MS', '1', '664'], ['MA', '212'], ['MZ', '258'], ['MM', '95'], ['NA', '264'], ['NR', '674'], ['NP', '977'],
  ['NL', '31'], ['NC', '687'], ['NZ', '64'], ['NI', '505'], ['NE', '227'], ['NG', '234'], ['NU', '683'],
  ['KP', '850'], ['MK', '389'], ['MP', '1', '670'], ['NO', '47'], ['OM', '968'], ['PK', '92'], ['PW', '680'],
  ['PS', '970'], ['PA', '507'], ['PG', '675'], ['PY', '595'], ['PE', '51'], ['PH', '63'], ['PL', '48'],
  ['PT', '351'], ['PR', '1', '787,939'], ['QA', '974'], ['RE', '262'], ['RO', '40'], ['RU', '7'], ['RW', '250'],
  ['KN', '1', '869'], ['LC', '1', '758'], ['VC', '1', '784'], ['WS', '685'], ['SM', '378'], ['ST', '239'],
  ['SA', '966'], ['SN', '221'], ['RS', '381'], ['SC', '248'], ['SL', '232'], ['SG', '65'], ['SX', '1', '721'],
  ['SK', '421'], ['SI', '386'], ['SB', '677'], ['SO', '252'], ['ZA', '27'], ['KR', '82'], ['SS', '211'],
  ['ES', '34'], ['LK', '94'], ['SD', '249'], ['SR', '597'], ['SE', '46'], ['CH', '41'], ['SY', '963'],
  ['TW', '886'], ['TJ', '992'], ['TZ', '255'], ['TH', '66'], ['TL', '670'], ['TG', '228'], ['TO', '676'],
  ['TT', '1', '868'], ['TN', '216'], ['TR', '90'], ['TM', '993'], ['TC', '1', '649'], ['TV', '688'], ['UG', '256'],
  ['UA', '380'], ['AE', '971'], ['GB', '44'], ['US', '1'], ['UY', '598'], ['UZ', '998'], ['VU', '678'],
  ['VA', '39'], ['VE', '58'], ['VN', '84'], ['VI', '1', '340'], ['YE', '967'], ['ZM', '260'], ['ZW', '263'],
].map(([iso, code, area]) => (area ? { iso: iso!, code: code!, area: area.split(',') } : { iso: iso!, code: code! }))

/** Where several countries share a code and nothing narrows it: the one it means by default. */
const PRIMARY: Record<string, string> = { '1': 'US', '7': 'RU', '44': 'GB', '39': 'IT', '262': 'RE' }

/** Countries whose national numbers carry a trunk `0` that is dropped after the country code. */
const TRUNK0 = new Set([
  'GB', 'FR', 'DE', 'IE', 'NL', 'BE', 'CH', 'AT', 'SE', 'FI', 'RO', 'BR', 'AU', 'NZ', 'ZA', 'IN', 'JP', 'LR', 'MM',
  'TR', 'UA', 'KR', 'CN', 'TW', 'TH', 'PH', 'ID', 'MY', 'PK', 'BD', 'NG', 'KE', 'EG', 'IL', 'AR', 'VN', 'LK', 'HR',
  'RS', 'BA', 'SI', 'MK', 'AL', 'BG', 'NP', 'IR', 'IQ', 'SA', 'AE', 'JO', 'SY', 'MA', 'DZ', 'GH', 'TZ', 'UG', 'ZM',
  'ZW', 'NA', 'ET', 'SD', 'AF', 'SK',
])

/** The usual national length, digits after the code, for the soft hint. */
const LENGTHS: Record<string, [number, number]> = {
  PT: [9, 9], ES: [9, 9], FR: [9, 9], DE: [6, 13], IT: [6, 11], GB: [9, 10], IE: [7, 9], NL: [9, 9], BE: [8, 9],
  CH: [9, 9], AT: [6, 13], SE: [7, 10], NO: [8, 8], DK: [8, 8], FI: [6, 11], PL: [9, 9], CZ: [9, 9], GR: [10, 10],
  RO: [9, 9], US: [10, 10], CA: [10, 10], MX: [10, 10], BR: [10, 11], AU: [9, 9], NZ: [8, 10], ZA: [9, 9],
  IN: [10, 10], SG: [8, 8], JP: [9, 10],
}

/** How the national digits are grouped for display, by code; otherwise threes. */
const GROUPS: Record<string, number[]> = {
  '1': [3, 3, 4],
  '33': [1, 2, 2, 2, 2],
  '44': [4, 6],
  '31': [1, 4, 4],
  '39': [3, 3, 4],
  '49': [3, 4, 4],
}

const CODES = [...new Set(CALLING.map((c) => c.code))].sort((a, b) => b.length - a.length)

/** The table entry for a country, by ISO code. */
export function callingFor(iso: string | null | undefined): CallingEntry | null {
  const up = (iso ?? '').toUpperCase()
  return CALLING.find((c) => c.iso === up) ?? null
}

/**
 * The country the digits (after `+`) dial: the longest code they start with; then, among the
 * countries sharing it, the one whose area prefix they carry, else `prefer` when it shares the code
 * (somebody who picked Canada stays Canada), else the code's default.
 */
export function detectCalling(digits: string, prefer?: string | null): CallingEntry | null {
  const code = CODES.find((c) => digits.startsWith(c))
  if (!code) return null
  const rest = digits.slice(code.length)
  const same = CALLING.filter((c) => c.code === code)
  const byArea = same.find((c) => c.area?.some((a) => rest.startsWith(a)))
  if (byArea) return byArea
  const preferred = prefer ? same.find((c) => c.iso === prefer.toUpperCase()) : undefined
  if (preferred) return preferred
  const primary = PRIMARY[code]
  return same.find((c) => c.iso === primary) ?? same.find((c) => !c.area) ?? same[0] ?? null
}

// ── Countries by name ───────────────────────────────────────────────────────────────────────────

/** Spellings a person may type in the address's country field, beyond the English name. */
const ALIASES: Record<string, string> = {
  uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', britain: 'GB', 'great britain': 'GB', usa: 'US', us: 'US',
  america: 'US', 'united states of america': 'US', españa: 'ES', espana: 'ES', deutschland: 'DE', italia: 'IT',
  nederland: 'NL', holland: 'NL', belgië: 'BE', belgique: 'BE', schweiz: 'CH', suisse: 'CH', svizzera: 'CH',
  österreich: 'AT', sverige: 'SE', norge: 'NO', danmark: 'DK', suomi: 'FI', polska: 'PL', 'czech republic': 'CZ',
  brasil: 'BR', méxico: 'MX', burma: 'MM', 'south korea': 'KR', 'north korea': 'KP', russia: 'RU',
}

let englishNames: Intl.DisplayNames | null | undefined
/** A region's English name, or its ISO code where Intl has none. */
export function regionName(iso: string, locale?: string): string {
  try {
    if (locale) return new Intl.DisplayNames([locale, 'en'], { type: 'region' }).of(iso) ?? iso
    if (englishNames === undefined) englishNames = new Intl.DisplayNames(['en'], { type: 'region' })
    return englishNames?.of(iso) ?? iso
  } catch {
    return iso
  }
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
}

/** A typed country ("Portugal", "PT", "united states") to its table entry, or null. */
export function countryDial(country: string | null | undefined): CallingEntry | null {
  const c = fold(country ?? '')
  if (!c) return null
  const alias = ALIASES[c]
  if (alias) return callingFor(alias)
  if (/^[a-z]{2}$/.test(c)) return callingFor(c)
  return CALLING.find((x) => fold(regionName(x.iso)) === c) ?? null
}

/** 🇵🇹 from PT. */
export function flagOf(iso: string): string {
  return /^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : ''
}

/** Miles where people measure in miles (US, Liberia, Myanmar); km everywhere else. */
export function unitForCountry(country: string | null | undefined): 'km' | 'mi' | null {
  const iso = countryDial(country)?.iso
  if (!iso) return null
  return ['US', 'LR', 'MM'].includes(iso) ? 'mi' : 'km'
}

/**
 * The picker's list for a search: by name (in `nameOf`'s language and in English), by ISO code, or
 * by calling code (`351`, `+351`). `first` (the chosen or detected country) leads; the rest follow
 * in name order.
 */
export function searchCountries(query: string, nameOf: (iso: string) => string, first: string[] = []): CallingEntry[] {
  const q = fold(query)
  const digits = q.replace(/^\+/, '')
  const hit = (c: CallingEntry): boolean => {
    if (!q) return true
    if (/^\d+$/.test(digits)) return c.code.startsWith(digits) || (c.area ?? []).some((a) => (c.code + a).startsWith(digits))
    return fold(nameOf(c.iso)).includes(q) || fold(regionName(c.iso)).includes(q) || c.iso.toLowerCase() === q
  }
  const rank = (iso: string) => {
    const i = first.indexOf(iso)
    return i < 0 ? first.length : i
  }
  return CALLING.filter(hit).sort((a, b) => rank(a.iso) - rank(b.iso) || nameOf(a.iso).localeCompare(nameOf(b.iso)))
}

// ── The field's text ────────────────────────────────────────────────────────────────────────────

export interface PhoneEdit {
  value: string
  caret: number
}

function group(national: string, code: string): string {
  const pattern = GROUPS[code]
  const out: string[] = []
  let i = 0
  if (pattern) {
    for (const n of pattern) {
      if (i >= national.length) break
      out.push(national.slice(i, i + n))
      i += n
    }
    if (i < national.length) out.push(national.slice(i))
    return out.join(' ')
  }
  while (i < national.length) {
    out.push(national.slice(i, i + 3))
    i += 3
  }
  // A lone last digit joins the group before it (`912 345 6789`, not `912 345 678 9`).
  if (out.length > 1 && out[out.length - 1]!.length === 1) out.splice(-2, 2, out[out.length - 2]! + out[out.length - 1]!)
  return out.join(' ')
}

/**
 * The text for these digits: `+`, the code, a space, the national digits in their groups. A code
 * with nothing after it yet ends in a space only when `trailing` (the prefill, ready to type into).
 */
export function formatPhoneText(digits: string, prefer?: string | null, trailing = false): string {
  const m = detectCalling(digits, prefer)
  if (!m) return `+${digits}`
  const national = digits.slice(m.code.length)
  if (!national) return `+${m.code}${trailing ? ' ' : ''}`
  return `+${m.code} ${group(national, m.code)}`
}

/** Where the caret goes after the `n`th digit of `value` (never before the `+`). */
function afterDigits(value: string, n: number): number {
  if (n <= 0) return 1
  let seen = 0
  for (let i = 1; i < value.length; i++) {
    if (/\d/.test(value[i]!)) seen++
    if (seen === n) return i + 1
  }
  return value.length
}

/**
 * After the browser changed the text (typing, a cut, an autofill): the `+` back in front, only
 * digits after it, the groups redrawn, and the caret after the same digit it was after, so the
 * formatting never fights the person's caret.
 */
export function editPhone(raw: string, caret: number, prefer?: string | null): PhoneEdit {
  const before = raw.slice(0, caret).replace(/\D/g, '').length
  const digits = raw.replace(/\D/g, '')
  const m = detectCalling(digits, prefer)
  const trailing = !!m && digits.length === m.code.length && /\d\s+$/.test(raw)
  const value = formatPhoneText(digits, prefer, trailing)
  return { value, caret: before >= digits.length ? value.length : afterDigits(value, before) }
}

/** Backspace. Never the `+`; over a space it takes the digit before it, so a space never traps it. */
export function backspacePhone(value: string, start: number, end: number, prefer?: string | null): PhoneEdit {
  if (start !== end) {
    const s = Math.max(1, start)
    if (end <= s) return { value, caret: s }
    return editPhone(value.slice(0, s) + value.slice(end), s, prefer)
  }
  let i = start - 1
  while (i >= 1 && value[i] === ' ') i--
  if (i < 1) return { value, caret: Math.max(1, start) }
  return editPhone(value.slice(0, i) + value.slice(start), i, prefer)
}

/** Forward delete, with the same two rules. */
export function deletePhone(value: string, start: number, end: number, prefer?: string | null): PhoneEdit {
  if (start !== end) return backspacePhone(value, start, end, prefer)
  const s = Math.max(1, start)
  let i = s
  while (i < value.length && value[i] === ' ') i++
  if (i >= value.length) return { value, caret: s }
  return editPhone(value.slice(0, s) + value.slice(i + 1), s, prefer)
}

/**
 * A paste. A whole international number (`+44 …`, `0044 …`) replaces the field. Anything else is
 * digits dropped in at the caret, after the fixed `+`: a paste without `+` gets one.
 */
export function pastePhone(value: string, start: number, end: number, text: string, prefer?: string | null): PhoneEdit {
  const t = text.trim()
  const intl = t.match(/^(\+|00)\s*(.*)$/s)
  if (intl) {
    const digits = intl[2]!.replace(/\D/g, '')
    const next = formatPhoneText(digits, prefer)
    return { value: next, caret: next.length }
  }
  const s = Math.max(1, start)
  const e = Math.max(s, end)
  const pasted = t.replace(/\D/g, '')
  return editPhone(value.slice(0, s) + pasted + value.slice(e), s + pasted.length, prefer)
}

/** The digits of the code and of the national number, as the field reads now. */
export function splitPhoneText(value: string, prefer?: string | null): { entry: CallingEntry | null; code: string; national: string } {
  const digits = value.replace(/\D/g, '')
  const entry = detectCalling(digits, prefer)
  return entry ? { entry, code: entry.code, national: digits.slice(entry.code.length) } : { entry: null, code: '', national: digits }
}

/** A picked country: only the code digits change; the rest of the number stays as typed. */
export function swapCode(value: string, iso: string, prefer?: string | null): PhoneEdit {
  const to = callingFor(iso)
  if (!to) return { value, caret: value.length }
  const { entry, national } = splitPhoneText(value, prefer)
  // With no code recognised yet the digits typed so far were a code being typed, not a number.
  const next = formatPhoneText(to.code + (entry ? national : ''), iso, true)
  return { value: next, caret: next.length }
}

/**
 * What is stored: E.164, the trunk 0 dropped where the country uses one; '' for no number, and '' for a
 * number that is not whole yet (2026-09-30: a business card showed "+3", a code nobody finished). Whole is
 * 7 to 15 digits with the code, the worker's rule for a business phone (`business-contact.ts`), so a
 * half-typed number is never saved, and `phoneHint` says so while it is on screen.
 */
export function phoneE164(value: string, prefer?: string | null): string {
  const { entry, code, national } = splitPhoneText(value, prefer)
  const n = entry ? (TRUNK0.has(entry.iso) ? national.replace(/^0+/, '') : national) : national
  if (entry && !n) return ''
  const e164 = `+${code}${n}`
  return wholePhone(e164) ? e164 : ''
}

/** 7 to 15 digits: E.164's ceiling, and the shortest real numbers with their code. */
export function wholePhone(e164: string): boolean {
  const digits = e164.replace(/\D/g, '').length
  return digits >= 7 && digits <= 15
}

/**
 * The field as it opens. A stored `+` number shows as it is (its own code, never replaced); a
 * stored national number takes the confirmed country's code; nothing stored shows the confirmed
 * country's code ready to type after, or just `+` when the country is only a guess.
 * `auto`: the code is the prefilled one, and follows the country.
 */
export function phoneTextFor(stored: string, country: string | null | undefined, confirmed: boolean): { value: string; iso: string | null; auto: boolean } {
  const raw = (stored ?? '').trim()
  const home = confirmed ? countryDial(country) : null
  if (raw.startsWith('+')) {
    const digits = raw.replace(/\D/g, '')
    const entry = detectCalling(digits, home?.iso)
    return { value: formatPhoneText(digits, entry?.iso), iso: entry?.iso ?? null, auto: false }
  }
  const national = raw.replace(/\D/g, '')
  if (home) {
    const n = TRUNK0.has(home.iso) ? national.replace(/^0+/, '') : national
    return { value: formatPhoneText(home.code + n, home.iso, true), iso: home.iso, auto: true }
  }
  return { value: `+${national}`, iso: null, auto: !national }
}

/** A soft hint when the national part is an unusual length for the country, else ''. */
export function phoneHint(value: string, prefer?: string | null): string {
  const { entry, national } = splitPhoneText(value, prefer)
  // Digits typed that do not make a whole number yet: it will not be saved, and the field says so. A
  // prefilled code with nothing after it is an empty field, not a half-typed one.
  const unsaved = !!national && !phoneE164(value, prefer)
  const NOT_SAVED = 'Not saved until the number is complete'
  if (!entry || !national) return unsaved ? NOT_SAVED : ''
  const digits = TRUNK0.has(entry.iso) ? national.replace(/^0+/, '') : national
  const len = LENGTHS[entry.iso]
  const usual = len && (digits.length < len[0] || digits.length > len[1])
    ? `Numbers here usually have ${len[0] === len[1] ? len[0] : `${len[0]}–${len[1]}`} digits`
    : ''
  return unsaved ? (usual ? `${usual}. ${NOT_SAVED}` : NOT_SAVED) : usual
}
