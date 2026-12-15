/**
 * Smart two-tier Live Chat Profanity Filter for ModaBox LIVE
 * Supports Bulgarian Cyrillic, Bulgarian Latin ("шльокавица"), mixed-script evasion,
 * stretched letters ("кууурва", "puuutka"), and spaced letters ("к.у.р.в.а").
 *
 * Behavior:
 * - Whole-word matches -> action: 'block' (automatically rejected before posting)
 * - Part-of-word matches (excluding safe words like "куриер", "куртка") -> action: 'flag'
 *   (message posts, but admin receives a red notification badge in Chat Moderation)
 */

export interface ProfanityAnalysisResult {
  action: 'allow' | 'block' | 'flag';
  matchedTerms: string[];
  reason: string | null;
}

/**
 * Exact whole-word profanity list (Bulgarian Cyrillic + Шльокавица + common English slurs).
 * Matched ONLY against whole tokens (after normalization & repeated-letter collapsing).
 */
const WHOLE_WORD_PROFANITIES = new Set<string>([
  // Bulgarian Cyrillic
  'кур',
  'кура',
  'курът',
  'курове',
  'курва',
  'курви',
  'курво',
  'курвата',
  'курвите',
  'курвенски',
  'курвенска',
  'курвар',
  'курварка',
  'путка',
  'путки',
  'путко',
  'путката',
  'путките',
  'путьо',
  'путяк',
  'гъз',
  'гъза',
  'гъзът',
  'гъзове',
  'гъзолизец',
  'еба',
  'ебе',
  'еби',
  'ебем',
  'ебати',
  'ебан',
  'ебана',
  'ебано',
  'ебани',
  'ебане',
  'ебач',
  'ебня',
  'наеба',
  'прееба',
  'изеба',
  'заеби',
  'разби',
  'пичка',
  'пички',
  'пичко',
  'пичката',
  'педераст',
  'педерасти',
  'педерас',
  'педал',
  'педали',
  'педер',
  'педалски',
  'шибан',
  'шибана',
  'шибано',
  'шибани',
  'шибаняк',
  'шибаняци',
  'шибам',
  'шибаш',
  'копеле',
  'копелета',
  'копелдак',
  'лайно',
  'лайна',
  'лайнар',
  'лайнян',
  'мърша',
  'мършо',
  'мърши',
  'дрисльо',
  'мангал',
  'мангали',
  'мангалка',
  'хуй',
  'хуя',
  'хуйове',
  'дебил',
  'кретен',
  'идиот',
  'тъпанар',
  'тъпанарка',
  'изрод',
  'изроди',
  'педофил',

  // Шльокавица (Bulgarian Latin variants: v/w, u/y, 4=ch, 6=sh, q=ya)
  'kur',
  'kura',
  'kurove',
  'kurva',
  'kurwa',
  'kurvi',
  'kurwi',
  'kurvo',
  'kurwo',
  'kurvata',
  'kurwata',
  'kurvenski',
  'kurvar',
  'kurwar',
  'putka',
  'putki',
  'putko',
  'putkata',
  'putio',
  'putyo',
  'pytka',
  'pytki',
  'gyz',
  'guz',
  'gyza',
  'guza',
  'guzove',
  'gyzove',
  'eba',
  'ebe',
  'ebi',
  'ebem',
  'ebati',
  'eban',
  'ebana',
  'ebano',
  'ebani',
  'ebane',
  'ebach',
  'eba4',
  'ebnya',
  'ebnq',
  'naeba',
  'preeba',
  'izeba',
  'zaebi',
  'pichka',
  'pi4ka',
  'pichki',
  'pi4ki',
  'pichko',
  'pi4ko',
  'pederast',
  'pederasti',
  'pederas',
  'pedal',
  'pedali',
  'peder',
  'pedalski',
  'shiban',
  '6iban',
  'shibana',
  '6ibana',
  'shibano',
  '6ibano',
  'shibani',
  '6ibani',
  'shibanyak',
  'shibanqk',
  '6ibanyak',
  '6ibanqk',
  'shibam',
  '6ibam',
  'kopele',
  'kopeleta',
  'kopeldak',
  'laino',
  'layno',
  'laina',
  'layna',
  'lainar',
  'lainqr',
  'mursha',
  'myrsha',
  'mur6a',
  'myr6a',
  'mangal',
  'mangali',
  'mangalka',
  'hui',
  'huy',
  'huj',
  'huq',
  'huya',
  'debil',
  'kreten',
  'idiot',
  'tupanar',
  'typanar',
  'tapanar',
  'izrod',
  'izrodi',
  'pedofil',

  // Common English profanity / slurs
  'fuck',
  'fucking',
  'fucker',
  'fucked',
  'motherfucker',
  'bitch',
  'bitches',
  'asshole',
  'cunt',
  'whore',
  'slut',
  'pussy',
  'dick',
  'faggot',
  'nigger',
  'retard',
]);

/**
 * Multi-word abusive phrases blocked immediately.
 */
const BLOCKED_PHRASES: string[] = [
  'майната ти',
  'майната му',
  'майната им',
  'да те еба',
  'мама ти еба',
  'еби си майката',
  'maynata ti',
  'mainata ti',
  'da te eba',
  'ebi si maikata',
  'ebi si maykata',
];

/**
 * Core profanity stems checked ONLY as substrings (part-of-word) to flag for admin review.
 * Never auto-blocked on substring match — only signals admin with a red badge.
 */
const PARTIAL_FLAG_ROOTS: string[] = [
  // Bulgarian Cyrillic stems
  'курв',
  'кур',
  'путк',
  'гъз',
  'пичк',
  'педер',
  'педал',
  'шибан',
  'копел',
  'лайн',
  'мангал',
  'ебат',
  'ебан',
  'прееб',
  'наеб',
  'заеб',
  'хуй',
  // Шльокавица stems
  'kurv',
  'kurw',
  'kur',
  'putk',
  'pytk',
  'gyz',
  'guz',
  'pichk',
  'pi4k',
  'peder',
  'pedal',
  'shib',
  '6ib',
  'kopel',
  'lain',
  'layn',
  'mangal',
  'ebat',
  'eban',
  'preeb',
  'naeb',
  'zaeb',
  // English stems
  'fuck',
  'bitch',
  'whore',
  'cunt',
  'nigg',
];

/**
 * E-commerce & everyday safe words that legitimately contain short roots like "кур"/"kur"/"гуз"
 * so normal customer questions ("Кога идва куриерът?", "Има ли куртка?") never false-flag.
 */
const SAFE_WORDS = new Set<string>([
  'куриер',
  'куриера',
  'куриерът',
  'куриери',
  'куриерска',
  'куриерски',
  'куриерско',
  'куриерската',
  'kurier',
  'kuriera',
  'kurieri',
  'kurierska',
  'kurierski',
  'куртка',
  'куртки',
  'куртката',
  'kurtka',
  'kurtki',
  'курс',
  'курса',
  'курсове',
  'kurs',
  'курорт',
  'курорта',
  'акуратно',
  'акуратна',
  'акуратен',
  'конкуренция',
  'конкурент',
  'конкурс',
  'екскурзия',
  'сигурно',
  'сигурна',
  'сигурен',
  'сигурност',
  'фигура',
  'фигури',
  'фигурата',
  'маникюр',
  'педикюр',
  'онлайн',
  'онлаин',
  'офлайн',
  'офлаин',
  'online',
  'offline',
  'headline',
  'deadline',
  'outline',
  'guzel',
  'kurierite',
  'sekuriti',
  'security',
  'courier',
  'couriers',
  'curated',
  'accurate',
  'occur',
  'occurs',
]);

// Map Latin lookalikes to Cyrillic for detecting mixed-script evasion (e.g. "кurva" or "пutka")
const LATIN_TO_CYRILLIC: Record<string, string> = {
  a: 'а',
  c: 'с',
  e: 'е',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
  b: 'в',
};

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  с: 'c',
  е: 'e',
  к: 'k',
  м: 'm',
  о: 'o',
  р: 'p',
  т: 't',
  х: 'x',
  у: 'y',
  в: 'v',
};

function collapseRepeats(word: string): string {
  // Collapse 2+ consecutive identical letters into 1 for stretched-word matching ("кууурва" -> "курва")
  return word.replace(/(.)\1+/gu, '$1');
}

function normalizeLeetLatin(word: string): string {
  // Keep 4/6 intact first for shlyokavitsa (pi4ka, 6iban), and also provide @/$/0/1/3 normalization
  return word
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e');
}

function hasCyrillic(str: string): boolean {
  return /[\u0400-\u04FF]/.test(str);
}

function hasLatin(str: string): boolean {
  return /[a-z]/i.test(str);
}

function buildTokenVariants(rawToken: string): string[] {
  const lower = rawToken.toLocaleLowerCase('bg-BG');
  const variants = new Set<string>([lower, collapseRepeats(lower)]);

  const leet = normalizeLeetLatin(lower);
  variants.add(leet);
  variants.add(collapseRepeats(leet));

  // If a single token mixes Cyrillic + Latin (deliberate obfuscation like "кurva"), normalize both ways
  if (hasCyrillic(lower) && hasLatin(lower)) {
    const toCyr = lower.replace(/[a-z]/g, (ch) => LATIN_TO_CYRILLIC[ch] || ch);
    const toLat = lower.replace(/[\u0400-\u04FF]/g, (ch) => CYRILLIC_TO_LATIN[ch] || ch);
    variants.add(toCyr);
    variants.add(collapseRepeats(toCyr));
    variants.add(toLat);
    variants.add(collapseRepeats(toLat));
  }

  return Array.from(variants);
}

/**
 * Reconstructs obfuscated single-character-spaced words like "к у р в а" or "k.u.r.v.a".
 */
function extractSpacedSingleCharRuns(message: string): string[] {
  const lower = message.toLocaleLowerCase('bg-BG');
  const runs: string[] = [];
  // Match 3+ single letters/digits separated by spaces, dots, dashes, underscores, or asterisks
  const regex = /(?:^|[^\p{L}\p{N}])((?:[\p{L}\p{N}][\s._\-*]+){2,}[\p{L}\p{N}])(?=$|[^\p{L}\p{N}])/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(lower)) !== null) {
    const joined = match[1].replace(/[\s._\-*]+/g, '');
    if (joined.length >= 3) {
      runs.push(joined);
    }
  }
  return runs;
}

export function analyzeLiveChatProfanity(
  message: string,
  isHost = false
): ProfanityAnalysisResult {
  if (isHost || !message || !message.trim()) {
    return { action: 'allow', matchedTerms: [], reason: null };
  }

  const normalizedMessage = message
    .toLocaleLowerCase('bg-BG')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Check multi-word abusive phrases (whole phrase boundary)
  for (const phrase of BLOCKED_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'u');
    if (re.test(normalizedMessage)) {
      return {
        action: 'block',
        matchedTerms: [phrase],
        reason: `Blocked phrase: ${phrase}`,
      };
    }
  }

  // Extract whole tokens (Unicode letters + digits so "pi4ka" and "6iban" stay intact)
  const rawTokens = normalizedMessage.match(/[\p{L}\p{N}@$]+/gu) || [];
  const spacedRuns = extractSpacedSingleCharRuns(normalizedMessage);

  // 2. Tier 1: Whole-word profanity check (including spaced-letter obfuscation)
  const blockedHits = new Set<string>();
  for (const token of [...rawTokens, ...spacedRuns]) {
    const variants = buildTokenVariants(token);
    for (const v of variants) {
      if (WHOLE_WORD_PROFANITIES.has(v)) {
        blockedHits.add(v);
        break;
      }
    }
  }

  if (blockedHits.size > 0) {
    const matched = Array.from(blockedHits);
    return {
      action: 'block',
      matchedTerms: matched,
      reason: `Blocked word: ${matched.join(', ')}`,
    };
  }

  // 3. Tier 2: Part-of-word substring check (signal admin with red badge, do NOT block)
  const flaggedHits = new Set<string>();
  for (const token of rawTokens) {
    const lower = token.toLocaleLowerCase('bg-BG');
    if (SAFE_WORDS.has(lower)) continue;

    const variants = buildTokenVariants(token);
    if (variants.some((v) => SAFE_WORDS.has(v))) continue;

    for (const v of variants) {
      for (const root of PARTIAL_FLAG_ROOTS) {
        // Only flag when the root is strictly a PART of a longer word (whole-word was checked above)
        if (v.length > root.length && v.includes(root)) {
          flaggedHits.add(root);
          break;
        }
      }
      if (flaggedHits.size > 0) break;
    }
  }

  if (flaggedHits.size > 0) {
    const matched = Array.from(flaggedHits);
    return {
      action: 'flag',
      matchedTerms: matched,
      reason: matched.join(', '),
    };
  }

  return { action: 'allow', matchedTerms: [], reason: null };
}
