const PROPER_START_TOKENS = [
  'Galgenbeck',
  'Sarkash',
  'Graven-Tosk',
  'Grift',
  'Kergüs',
  'Alliáns',
  'Wästland',
  'Schleswig',
  'Tveland',
  'Bergen',
  'Terion',
  'Südglans',
  'Crëlut',
  'Lake',
  'King',
  'Prince',
  'Lady',
  'Brother',
  'Anthelia',
  'Verhu',
  'Nechrubel',
  'Tergol',
  'Zigmund',
  'Ghast',
  'Bark-Witch',
  'PCs',
  'PC',
  'HE',
  'SHE',
  'Their',
  'They',
];

const IMPERATIVE_SPARK_PREFIXES = [
  'Sabotage ',
  'Map ',
  'Find ',
  'Defend ',
  'Steal ',
  'Go ',
  'Pardon ',
  'Gain ',
  'Take ',
  'Stop ',
];

const TERRIBLE_PHRASE_MAP: Record<string, string> = {
  'Inferiority complex': 'plagued by an inferiority complex',
  'Problems with authority': 'quick to clash with authority',
  'Loud mouth': 'loud-mouthed',
};

const ORIGIN_PREFIX_RE =
  /^(?:Earliest Memories|Bad Birth|Eldritch Origins|Things were going so well, until\.\.\.|Unholy Origins|Probably Raised In):\s*/i;

export function stripTrailingPunct(text: string): string {
  return text.trim().replace(/[.:]+$/g, '').trim();
}

export function ensureTerminalPunct(text: string, fallback = '.'): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (trimmed.endsWith('"')) {
    const inner = trimmed.slice(0, -1).replace(/\.{2,}$/, '.');
    if (/[.!?]$/.test(inner)) return `${inner}"`;
    return `${inner}${fallback}"`;
  }
  const collapsed = trimmed.replace(/\.{2,}$/, '.').replace(/:+$/, '');
  if (/[.!?]$/.test(collapsed)) return collapsed;
  return `${collapsed}${fallback}`;
}

export function lowercaseInitialKeepProper(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  for (const token of PROPER_START_TOKENS) {
    if (
      trimmed.startsWith(token) &&
      (trimmed.length === token.length || /[\s,'’\-:."]/.test(trimmed.charAt(token.length)))
    ) {
      return trimmed;
    }
  }
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function titleCaseDungeonName(first: string, second: string): string {
  const s = second.trim();
  const secondTitle = s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  return `The ${first.trim()} ${secondTitle}`;
}

export function formatContactPhrase(who: string): { phrase: string; isPlural: boolean } {
  const trimmed = who.trim();
  if (!trimmed) return { phrase: 'a hooded courier', isPlural: false };
  const lower = lowercaseInitialKeepProper(trimmed);
  if (/^faint whispers\b/i.test(lower)) {
    return { phrase: lower, isPlural: true };
  }
  if (/^(a|an|the)\s+/i.test(lower)) {
    return { phrase: lower, isPlural: false };
  }
  const article = /^[aeiou]/i.test(lower) ? 'an' : 'a';
  return { phrase: `${article} ${lower}`, isPlural: false };
}

export function formatSparkClause(spark: string): string {
  const cleaned = ensureTerminalPunct(spark);
  const isImperative = IMPERATIVE_SPARK_PREFIXES.some((prefix) => cleaned.startsWith(prefix));
  if (isImperative) {
    return `They need someone to ${lowercaseInitialKeepProper(cleaned)}`;
  }
  return `Trouble is already loose — ${lowercaseInitialKeepProper(cleaned)}`;
}

export function formatDwellerPhrase(dwellers: string): string {
  const trimmed = dwellers.trim();
  if (!trimmed) return 'unnamed horrors';
  const lower = lowercaseInitialKeepProper(trimmed);
  const needsArticle =
    /^(Nechrubel-worshipping lich|heretic cult|desperate thieves guild)\b/i.test(lower);
  if (needsArticle) {
    return `a ${lower}`;
  }
  return lower;
}

export function stripOriginPrefix(origin: string): string {
  return origin.trim().replace(ORIGIN_PREFIX_RE, '').trim();
}

export function formatTerribleTrait(trait: string): string {
  const trimmed = trait.trim();
  return TERRIBLE_PHRASE_MAP[trimmed] ?? trimmed.toLowerCase();
}

export function toThirdPersonProse(text: string): string {
  let out = text.trim();
  // Convert inline colons inside descriptive fragments into commas
  out = out.replace(/:\s+/g, ', ');
  // Pronouns: handle object forms before subject forms
  out = out.replace(/\b(with|to|for|from|on|around|forced|tell)\s+you\b/gi, (_, prep: string) => `${prep} them`);
  out = out.replace(/\byourself\b/gi, (m) => (m[0] === 'Y' ? 'Themselves' : 'themselves'));
  out = out.replace(/\byour own\b/gi, (m) => (m[0] === 'Y' ? 'Their own' : 'their own'));
  out = out.replace(/\byours\b/gi, (m) => (m[0] === 'Y' ? 'Theirs' : 'theirs'));
  out = out.replace(/\byour\b/gi, (m) => (m[0] === 'Y' ? 'Their' : 'their'));
  out = out.replace(/\byou\b/gi, (m) => (m[0] === 'Y' ? 'They' : 'they'));
  // Simple verb agreement after 2nd->3rd conversion
  out = out.replace(/\b(They|they)\s+is\b/g, '$1 are');
  out = out.replace(/\b(They|they)\s+was\b/g, '$1 were');
  out = out.replace(/\b(They|they)\s+has\b/g, '$1 have');
  return out;
}

export function formatBrokenBodyClause(text: string): string {
  let out = toThirdPersonProse(text);
  // Strip parenthetical rule mechanics from narrative bio prose
  out = out.replace(/\s*\(d\d+ damage\)/gi, '');
  out = stripTrailingPunct(out);
  out = lowercaseInitialKeepProper(out);
  return ensureTerminalPunct(out);
}

export function formatOriginSentence(classId: string, rawOrigin: string): string {
  const stripped = toThirdPersonProse(stripOriginPrefix(rawOrigin));
  if (classId === 'classless' || !stripped) {
    return 'Their earliest days fade into rumor, only another mud-caked drifter of the Dying World left standing.';
  }
  const clean = ensureTerminalPunct(stripped);
  if (classId === 'fanged_deserter') {
    return `Their earliest memories cling to ${lowercaseInitialKeepProper(clean)}`;
  }
  if (classId === 'gutterborn_scum') {
    return `Bad birth marked them from their first breath — ${lowercaseInitialKeepProper(clean)}`;
  }
  if (classId === 'esoteric_hermit') {
    let clause = lowercaseInitialKeepProper(clean);
    if (/^single child survivor\b/i.test(clause)) {
      clause = `the ${clause}`;
    }
    return `Their strange path began with ${clause}`;
  }
  if (classId === 'wretched_royalty') {
    return `Things had gone well enough until ${lowercaseInitialKeepProper(clean)}`;
  }
  if (classId === 'heretical_priest') {
    let clause = lowercaseInitialKeepProper(clean);
    if (/^(massacred|secret)\b/i.test(clause)) {
      clause = `a ${clause}`;
    }
    return `Their unholy calling began around ${clause}`;
  }
  if (classId === 'occult_herbmaster') {
    return `They were probably raised in ${lowercaseInitialKeepProper(clean)}`;
  }
  return `Their past traces back to ${lowercaseInitialKeepProper(clean)}`;
}

export function toThirdPersonSentence(text: string): string {
  let out = toThirdPersonProse(text);
  // Strip mechanical d20 whistle note in Bad Habit #19 from narrative prose (kept verbatim on Character Sheet)
  out = out.replace(/\s*Whistle when [^.]+d20\.?$/i, '').trim();
  // Clean common second-sentence fragments in Bad Habits / Troubling Tales
  out = out.replace(/\.\s+Has proof\b/g, '. They keep proof');
  out = out.replace(/\.\s+Carry it with them,/g, '. They carry it with them,');

  const trimmed = out.trim();
  if (/^(They|Their|A\s+puzzle|Evil\s+creatures|A\s+battle|After\s+|Cursed\s+to|Violence\s+|")/.test(trimmed)) {
    return ensureTerminalPunct(trimmed);
  }
  if (/^Best friend is\b/i.test(trimmed)) {
    return ensureTerminalPunct(`Their ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^Stress response is\b/i.test(trimmed)) {
    return ensureTerminalPunct(`Their ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^Permanent phlegm\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They carry a ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^(Pyromaniac|Gambling addict)\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are a ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^(Inveterate|Insecure)\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are an ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^An identity thief\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are an ${trimmed.slice(3)}`);
  }
  if (/^Escaped cult member\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are an ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^A nihilist\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are a ${trimmed.slice(2)}`);
  }
  if (/^(Unable|Pursued|In massive debt|Banished|At permanent war|Being tracked)\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They are ${lowercaseInitialKeepProper(trimmed)}`);
  }
  if (/^(Obsessively|Won't|Can't|Cannot|Laugh|Consistently|Have\s|Had\s|Deserted|Very recently)\b/i.test(trimmed)) {
    return ensureTerminalPunct(`They ${lowercaseInitialKeepProper(trimmed)}`);
  }

  return ensureTerminalPunct(trimmed);
}
