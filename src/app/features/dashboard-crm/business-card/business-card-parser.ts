/**
 * Turns the raw OCR text of a business card (English, French, German or Italian) into contact fields.
 * Simple, explainable rules: regular expressions for e-mail, web, phones and postal codes, keyword
 * lists for job titles, legal forms and street names. A field that is not recognised stays empty.
 */
export interface ParsedBusinessCard {
  firstName: string;
  lastName: string;
  company: string;
  jobTitle: string;
  email: string;
  phone: string;
  mobile: string;
  website: string;
  address: string;
  postalCode: string;
  city: string;
  country: string;
}

export function emptyParsedCard(): ParsedBusinessCard {
  return {
    firstName: '', lastName: '', company: '', jobTitle: '', email: '', phone: '', mobile: '',
    website: '', address: '', postalCode: '', city: '', country: ''
  };
}

/** Number of fields that were filled: used to tell an unreadable card from a sparse one. */
export function filledFieldCount(card: ParsedBusinessCard): number {
  return Object.values(card).filter(value => !!value).length;
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/i;
const WEBSITE = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|eu|fr|de|it|ch|at|be|lu|nl|es|pt|uk|co\.uk|io|biz|info|tn|ma|dz)(?:\/[^\s]*)?)\b/i;
const PHONE = /(?:\+|00)?\d[\d\s().\/-]{6,}\d/g;

const MOBILE_LABEL = /\b(mob(?:ile?)?|cell(?:ulare|phone)?|portable|port|handy|gsm|m)\b\.?\s*[:.]?/i;
const PHONE_LABEL = /\b(t[eé]l(?:[eé]phone|efon[oe]?)?|phone|fon|ph|t|office|bureau|ufficio|direct|dir|zentrale|standard)\b\.?\s*[:.]?/i;
const FAX_LABEL = /\b(fax|t[eé]l[eé]copie|telefax)\b/i;
const WEB_LABEL = /^(web(?:site)?|site(?: web)?|internet|url|sito)\s*[:.]?\s*/i;
const EMAIL_LABEL = /^(e-?mail|mail|courriel|posta)\s*[:.]?\s*/i;

const HONORIFICS = /^(m\.|mr\.?|mrs\.?|ms\.?|mme\.?|mlle\.?|dr\.?|prof\.?|herr|frau|sig\.?(?:ra)?|dott\.?(?:ssa)?|ing\.?|avv\.?|arch\.?|dipl\.?-?ing\.?)\s+/i;

const LEGAL_FORM = /\b(gmbh|ag|kg|ohg|ug|gbr|e\.?\s?v\.?|s\.?\s?a\.?\s?s\.?u?|s\.?\s?a\.?\s?r\.?\s?l\.?|s\.?\s?a\.?|eurl|s\.?\s?r\.?\s?l\.?s?|s\.?\s?p\.?\s?a\.?|s\.?\s?n\.?\s?c\.?|ltd\.?|limited|llc|inc\.?|corp\.?|plc|b\.?\s?v\.?|n\.?\s?v\.?|group|groupe|gruppe|gruppo|holding|& co\.?)(?=\s|$|[,.)])/i;

const TITLE_WORDS = [
  // English
  'manager', 'director', 'engineer', 'sales', 'head', 'chief', 'ceo', 'cto', 'cfo', 'coo', 'cio', 'founder', 'co-founder',
  'president', 'vice', 'vp', 'consultant', 'officer', 'executive', 'assistant', 'specialist', 'architect', 'developer',
  'analyst', 'buyer', 'purchasing', 'marketing', 'account', 'partner', 'owner', 'coordinator', 'representative', 'lead',
  'supervisor', 'administrator', 'technician', 'designer', 'advisor', 'project',
  // French
  'directeur', 'directrice', 'responsable', 'ingénieur', 'ingenieur', 'fondateur', 'fondatrice', 'président', 'présidente',
  'gérant', 'gérante', 'chargé', 'chargée', 'commercial', 'commerciale', 'technicien', 'technicienne', 'chef', 'attaché',
  'attachée', 'conseiller', 'conseillère', 'coordinateur', 'coordinatrice', 'représentant', 'représentante', 'achats', 'projet',
  'associé', 'associée', 'adjoint', 'adjointe',
  // German
  'geschäftsführer', 'geschäftsführerin', 'leiter', 'leiterin', 'vertrieb', 'vertriebsleiter', 'einkauf', 'einkäufer',
  'inhaber', 'inhaberin', 'berater', 'beraterin', 'prokurist', 'vorstand', 'referent', 'referentin', 'techniker',
  'abteilungsleiter', 'projektleiter', 'projektleiterin', 'verkaufsleiter', 'außendienst', 'innendienst', 'sachbearbeiter',
  'sachbearbeiterin', 'mitarbeiter', 'mitarbeiterin', 'bereichsleiter', 'key',
  // Italian
  'direttore', 'direttrice', 'responsabile', 'amministratore', 'delegato', 'commerciale', 'titolare', 'socio', 'consulente',
  'tecnico', 'ufficio', 'acquisti', 'vendite', 'progetto', 'presidente', 'export', 'area'
];

const STREET_WORDS = /\b(rue|avenue|av\.?|bd\.?|boulevard|chemin|ch\.|allée|allee|place|pl\.|quai|route|rte\.?|impasse|cours|zone|za|zi|parc|bât\.?|batiment|bâtiment|str\.?|stra(?:ss|ß)e|weg|platz|gasse|ring|damm|ufer|chaussee|via|viale|v\.le|corso|c\.so|piazza|p\.zza|largo|vicolo|strada|località|loc\.|street|st\.|road|rd\.?|lane|ln\.?|drive|dr\.?|way|square|sq\.?|suite|floor|po box|bp|cs|postfach|casella)\b/i;
const STREET_SUFFIX = /(stra(?:ss|ß)e|str\.|weg|platz|gasse|allee|ring|damm)\s*\d/i;

/** EU postal code followed by the city: "75008 Paris", "D-80331 München", "20121 Milano (MI)", "1201 Genève". */
const POSTAL_CITY = /(?:^|[\s,])(?:(F|D|I|CH|A|B|L|NL|E|P)\s?-\s?)?(\d{4,5})\s+([A-ZÀ-ÖØ-Þa-zß-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿß'’ .-]{1,40}?)(?:\s*\(([A-Z]{2})\))?\s*(?:[,;]|$)/;
/** UK postcode: "London EC1A 1BB". */
const UK_POSTCODE = /^(.*?)[,\s]+([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})\s*$/;

const COUNTRY_PREFIX: Record<string, string> = {
  F: 'France', D: 'Germany', I: 'Italy', CH: 'Switzerland', A: 'Austria', B: 'Belgium', L: 'Luxembourg',
  NL: 'Netherlands', E: 'Spain', P: 'Portugal'
};

/** Country names in English, French, German and Italian → the CRM's English country name. */
const COUNTRIES: Array<[RegExp, string]> = [
  [/\b(france|frankreich|francia)\b/i, 'France'],
  [/\b(germany|allemagne|deutschland|germania)\b/i, 'Germany'],
  [/\b(italy|italie|italien|italia)\b/i, 'Italy'],
  [/\b(switzerland|suisse|schweiz|svizzera)\b/i, 'Switzerland'],
  [/\b(austria|autriche|österreich|osterreich)\b/i, 'Austria'],
  [/\b(belgium|belgique|belgien|belgio)\b/i, 'Belgium'],
  [/\b(luxembourg|luxemburg|lussemburgo)\b/i, 'Luxembourg'],
  [/\b(netherlands|pays-bas|niederlande|paesi bassi|nederland)\b/i, 'Netherlands'],
  [/\b(spain|espagne|spanien|spagna|españa)\b/i, 'Spain'],
  [/\b(portugal|portogallo)\b/i, 'Portugal'],
  [/\b(united kingdom|royaume-uni|vereinigtes königreich|regno unito|england|uk)\b/i, 'United Kingdom'],
  [/\b(united states|usa|états-unis|etats-unis|vereinigte staaten|stati uniti)\b/i, 'United States'],
  [/\b(tunisia|tunisie|tunesien)\b/i, 'Tunisia'],
  [/\b(morocco|maroc|marokko|marocco)\b/i, 'Morocco'],
  [/\b(algeria|algérie|algerie|algerien)\b/i, 'Algeria'],
  [/\b(poland|pologne|polen|polonia)\b/i, 'Poland']
];

export function parseBusinessCard(rawText: string): ParsedBusinessCard {
  const card = emptyParsedCard();
  const lines = (rawText || '')
    .split(/\r?\n/)
    // "|" glued to a word is a misread "l" ("|.rossi@..."); other bars are separators
    .map(line => joinSpacedEmail(line.replace(/(^|\s)\|(?=[.\w])/g, '$1l').replace(/[|_•·]+/g, ' ').replace(/\s+/g, ' ').trim()))
    .map(line => line.replace(/^@\s+|\s+@$/g, ''))   // a lone "@" at either end is logo noise, not an e-mail
    .flatMap(splitMergedColumns)
    .filter(line => line.length > 1);
  const used = new Set<number>();

  // 1. E-mail (OCR sometimes inserts spaces around "@")
  lines.forEach((line, i) => {
    if (card.email) return;
    const match = line.replace(/\s*@\s*/g, '@').match(EMAIL);
    if (match) {
      card.email = match[0].toLowerCase();
      if (line.replace(EMAIL_LABEL, '').replace(/\s*@\s*/g, '@').trim().length <= match[0].length + 2) used.add(i);
    }
  });

  // 2. Website
  lines.forEach((line, i) => {
    if (card.website || line.includes('@')) return;
    const text = line.replace(WEB_LABEL, '');
    const match = text.match(WEBSITE);
    if (match && (/^(https?:|www\.)/i.test(match[1]) || WEB_LABEL.test(line) || text.trim() === match[1])) {
      card.website = match[1].replace(/[.,;]+$/, '').toLowerCase();
      if (text.trim().length <= match[1].length + 2) used.add(i);
    }
  });

  // 3. Phones, classified by their label, then by well-known mobile prefixes
  const unlabelled: string[] = [];
  lines.forEach((line, i) => {
    if (line.includes('@')) return;
    const numbers = phoneNumbers(line);
    if (!numbers.length) return;
    if (FAX_LABEL.test(line) && numbers.length === 1) { used.add(i); return; }
    // one line can hold "T +33 1 23 45 67 89 M +33 6 12 34 56 78"
    const segments = line.split(/(?=\b(?:mob(?:ile?)?|cell(?:ulare)?|portable|port|handy|gsm|m|t[eé]l(?:[eé]phone|efon[oe]?)?|phone|fon|ph|t|fax|telefax)\b\.?\s*[:.]?\s*(?:\+|00|\d|\())/i);
    for (const segment of segments) {
      for (const number of phoneNumbers(segment)) {
        if (FAX_LABEL.test(segment)) continue;
        if (MOBILE_LABEL.test(segment) && /^\s*(mob|cell|portable|port|handy|gsm|m)\b/i.test(segment)) setOnce(card, 'mobile', number);
        else if (PHONE_LABEL.test(segment) && /^\s*(t[eé]l|phone|fon|ph|t|office|bureau|ufficio|direct|dir|zentrale|standard)\b/i.test(segment)) setOnce(card, 'phone', number);
        else unlabelled.push(number);
      }
    }
    if (line.replace(PHONE, '').replace(/[^a-zà-ÿ]/gi, '').length <= 14) used.add(i);
  });
  for (const number of unlabelled) {
    if (isMobileNumber(number)) setOnce(card, 'mobile', number);
    else setOnce(card, 'phone', number);
  }

  // 4. Postal code + city, street address, country
  lines.forEach((line, i) => {
    if (card.postalCode || line.includes('@')) return;
    const parts = line.split(/\s*[,;]\s*/);
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const eu = (' ' + part).match(POSTAL_CITY);
      const uk = !eu ? part.match(UK_POSTCODE) : null;
      if (eu && !looksLikePhone(part)) {
        card.postalCode = eu[2];
        card.city = eu[3].trim().replace(/[.,-]+$/, '');
        if (eu[1]) card.country = COUNTRY_PREFIX[eu[1].toUpperCase()] || '';
      } else if (uk && uk[1].trim() && !/\d/.test(uk[1])) {
        card.postalCode = uk[2].toUpperCase();
        card.city = uk[1].trim();
        card.country = card.country || 'United Kingdom';
      } else continue;
      used.add(i);
      const before = parts.slice(0, p).join(', ').trim();
      const after = parts.slice(p + 1).join(' ').trim();
      if (before && isStreet(before)) card.address = before;
      else if (i > 0 && !used.has(i - 1) && isStreet(lines[i - 1])) { card.address = lines[i - 1]; used.add(i - 1); }
      if (after) { const country = countryOf(after); if (country) card.country = country; }
      break;
    }
  });
  if (!card.address) {
    lines.forEach((line, i) => {
      if (card.address || used.has(i) || line.includes('@')) return;
      if (isStreet(line) && /\d/.test(line)) { card.address = line.replace(/,\s*$/, ''); used.add(i); }
    });
  }
  lines.forEach((line, i) => {
    if (line.includes('@')) return;
    const country = countryOf(line);
    if (!country) return;
    if (!card.country) card.country = country;
    if (line.replace(/[^a-zà-ÿ]/gi, '').length <= 22 && !/\d/.test(line)) used.add(i);
  });

  // 5. Remaining text lines: job title, company and person
  const remaining = lines
    .map((line, i) => ({ line: line.replace(HONORIFICS, ''), i }))
    .filter(item => !used.has(item.i) && !/\d{3,}/.test(item.line) && !item.line.includes('@') && /[a-zà-ÿ]/i.test(item.line));

  const company = remaining.find(item => LEGAL_FORM.test(item.line))
    || remaining.find(item => matchesDomain(item.line, card.email, card.website));
  if (company) { card.company = cleanCompany(company.line); used.add(company.i); }

  const title = remaining.find(item => !used.has(item.i) && isJobTitle(item.line));
  if (title) { card.jobTitle = title.line.replace(/^[-–,\s]+|[-–,\s]+$/g, ''); used.add(title.i); }

  const nameCandidates = remaining.filter(item => !used.has(item.i) && isPersonName(item.line));
  const name = nameCandidates.find(item => matchesEmailName(item.line, card.email)) || nameCandidates[0];
  if (name) {
    const [first, last] = splitName(name.line);
    card.firstName = first;
    card.lastName = last;
    used.add(name.i);
  }
  repairEmailFirstName(card, lines);
  return card;
}

function setOnce(card: ParsedBusinessCard, key: 'phone' | 'mobile', value: string): void {
  if (!card[key]) card[key] = value;
}

function phoneNumbers(text: string): string[] {
  return (text.match(PHONE) || [])
    .map(value => value.replace(/[\s.\/-]+/g, ' ').replace(/\s*\(\s*0\s*\)\s*/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(value => {
      const digits = value.replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15;
    });
}

function looksLikePhone(text: string): boolean {
  return phoneNumbers(text).length > 0 && (/^\s*(\+|00)/.test(text) || PHONE_LABEL.test(text) || MOBILE_LABEL.test(text));
}

/** Mobile ranges of the supported countries: FR 06/07, DE 015x-017x, IT 3xx, CH 07x, AT 06xx, BE 04xx, UK 07. */
function isMobileNumber(number: string): boolean {
  const digits = number.replace(/[^\d+]/g, '').replace(/^00/, '+');
  return /^(\+33|0)[67]\d{8}$/.test(digits)
    || /^(\+49|0)1[5-7]\d{7,10}$/.test(digits)
    || /^(\+39)?3\d{8,9}$/.test(digits)
    || /^(\+41|0)7[5-9]\d{7}$/.test(digits)
    || /^(\+43|0)6[5-9]\d{6,10}$/.test(digits)
    || /^(\+32|0)4\d{8}$/.test(digits)
    || /^(\+44|0)7\d{9}$/.test(digits);
}

function isStreet(line: string): boolean {
  return STREET_WORDS.test(line) || STREET_SUFFIX.test(line);
}

function countryOf(text: string): string {
  for (const [pattern, name] of COUNTRIES) if (pattern.test(text)) return name;
  return '';
}

function isJobTitle(line: string): boolean {
  const words = line.toLowerCase().split(/[\s,/&|()-]+/).filter(Boolean);
  return words.length <= 8 && words.some(word => TITLE_WORDS.includes(word));
}

function isPersonName(line: string): boolean {
  if (LEGAL_FORM.test(line) || isJobTitle(line) || isStreet(line)) return false;
  const words = line.split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  return words.every(word => /^[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿß'’-]*\.?$/.test(word) || /^[A-ZÀ-ÖØ-Þ]\.$/.test(word));
}

function splitName(line: string): [string, string] {
  const words = line.split(' ').filter(Boolean);
  const upper = (word: string) => word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word);
  const allUpper = words.every(upper);
  if (!allUpper && upper(words[0]) && !words.slice(1).some(upper)) {
    // "MARTIN Julie"
    return [words.slice(1).join(' '), capitalise(words[0])];
  }
  if (!allUpper && words.slice(1).every(upper) && !upper(words[0])) {
    // "Julie MARTIN"
    return [words[0], words.slice(1).map(capitalise).join(' ')];
  }
  const fixed = allUpper ? words.map(capitalise) : words;
  return [fixed[0], fixed.slice(1).join(' ')];
}

function capitalise(word: string): string {
  return word.toLowerCase().replace(/(^|[-'’\s])([a-zà-ÿ])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function cleanCompany(line: string): string {
  let name = line.replace(/^[-–,\s]+|[-–,\s]+$/g, '');
  // a logo next to the name is often read as "@", "©", "(wr)" or a stray letter
  const noise = /\s+(?:[^\p{L}\p{N}\s]+|\(\w{1,3}\)|\p{L})$/u;
  while (noise.test(name)) name = name.replace(noise, '');
  return name;
}

/**
 * OCR can drop the dot in "julie.martin@…", leaving "… julie martin@…" (and "julie" glued to the address).
 * When the word just before the e-mail is the person's first name, put it back into the e-mail.
 */
function repairEmailFirstName(card: ParsedBusinessCard, lines: string[]): void {
  if (!card.email || !card.firstName) return;
  const first = fold(card.firstName);
  const local = card.email.split('@')[0];
  if (first.length < 2 || fold(local).includes(first)) return;
  const at = lines.findIndex(line => line.toLowerCase().includes(card.email));
  if (at < 0) return;
  const before = (lines[at].slice(0, lines[at].toLowerCase().indexOf(card.email)).trim() || (at > 0 ? lines[at - 1] : '')).split(' ');
  if (fold(before[before.length - 1] || '') !== first) return;
  card.email = `${before[before.length - 1].toLowerCase()}.${card.email}`;
  const tail = new RegExp(`\\s+${card.firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  if (tail.test(card.address)) card.address = card.address.replace(tail, '');
  if (tail.test(card.city)) card.city = card.city.replace(tail, '');
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** OCR of a camera photo sometimes puts a space after the dots of an e-mail: "julie. martin@acme. fr". */
function joinSpacedEmail(line: string): string {
  line = line
    // "sarah.j@northwind.co uk": second-level endings split by OCR
    .replace(/(@[a-z0-9.-]+\.(?:co|com|org|net|ac|gov))\s(uk|au|nz|za|jp|in|il|kr|tr|br|mx)\b/gi, '$1.$2')
    // "p weber@weber.de": a lone initial before the local part lost its dot ("E" is left alone: it labels e-mails)
    .replace(/(^|\s)([a-df-z])\s(?=[a-z][a-z0-9._%+-]*\s?@)/gi, '$1$2.');
  return line.replace(/[a-z0-9._%+-]+(?:\.\s[a-z0-9._%+-]+)*\s?@\s?[a-z0-9-]+(?:\.\s?[a-z0-9-]+)+/gi,
    email => email.replace(/\s+/g, ''));
}

/**
 * Cards often have two columns (address on the left, contact details on the right) that OCR reads as one line:
 * "12 rue de la Paix julie.martin@acme.fr" or "Industriestraße 45 Mobil: +49 171 2345678".
 * Split before an e-mail, a website or a labelled phone number that follows other text.
 */
function splitMergedColumns(line: string): string[] {
  const starts = [
    line.search(/\s[a-z0-9._%+-]+@[a-z0-9-]+\./i),
    line.search(/\s(?:https?:\/\/|www\.)/i),
    line.search(/\s(?:t[eé]l(?:[eé]phone|efon[oe]?)?|phone|mob(?:ile?)?|mobil|cell|portable|handy|gsm|fax|e-?mail)\b\.?\s*:?\s*(?:\+|00|\d|\()/i)
  ].filter(index => index > 0);
  if (!starts.length) return [line];
  const at = Math.min(...starts);
  const left = line.slice(0, at).trim();
  // keep "Tel. +33 ... Mob. +33 ..." together: the phone parser already handles several labels on one line
  if (!/\p{L}{2,}/u.test(left) || /^(?:t[eé]l|phone|mob|mobil|cell|portable|handy|gsm|fax|m|t)\b/i.test(left)) return [line];
  return [left, ...splitMergedColumns(line.slice(at).trim())];
}

/** "ACME Logistique" matches "j.martin@acme-logistique.fr" or "www.acme-logistique.fr". */
function matchesDomain(line: string, email: string, website: string): boolean {
  const host = (website || email.split('@')[1] || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/.]/)[0];
  if (!host || host.length < 3) return false;
  const label = host.replace(/[^a-z0-9]/g, '');
  const text = line.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return text.length >= 3 && (text.includes(label) || label.includes(text));
}

/** "Julie Martin" matches "julie.martin@…" or "jmartin@…". */
function matchesEmailName(line: string, email: string): boolean {
  if (!email) return false;
  const local = email.split('@')[0].toLowerCase();
  return line.toLowerCase().split(' ').some(word => word.length > 2 && local.includes(
    word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '')));
}
