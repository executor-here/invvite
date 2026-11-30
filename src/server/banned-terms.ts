/**
 * Banned visual tropes derived directly from sys.md Section 6 ("Avoid").
 * Kept in a single module so prompt compilation and golden-set eval share one source of truth.
 */
export const BANNED_PROMPT_TERMS = [
  'neon purple gradients',
  'neon cyan gradients',
  'neon gradients',
  'neon purple',
  'neon cyan',
  'glow rings',
  'glowing rings',
  'glossy 3d balloons',
  '3d balloons',
  'confetti bursts',
  'confetti',
  'chrome spheres',
  'glassmorphism',
  'pixar characters',
  'plastic characters',
  'pixar',
  'sparkles',
  'sparkle icons',
  'lens flares',
  'lens flare',
  'golden swirls',
  'text walls',
  'stock-photo crowds',
  'stock photo crowds',
  'airbrushed skin',
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BANNED_TERM_PATTERN = new RegExp(
  `\\b(?:${BANNED_PROMPT_TERMS.map(escapeRegExp).join('|')})\\b`,
  'gi',
);

// Matches positive-prompt negation clauses like "No neon gradients", "without sparkles", "avoid confetti bursts"
const NEGATION_CLAUSE_PATTERN =
  /(?:^|[.,;]\s*|\s+)\b(?:no|without|avoid|avoiding|exclude|excluding|never)\b[^.,;]*/gi;

const NEGATED_BANNED_PATTERN = new RegExp(
  `\\b(?:no|without|avoid|exclude)\\b[^.,;]*\\b(?:${BANNED_PROMPT_TERMS.map(escapeRegExp).join('|')})\\b`,
  'i',
);

export function sanitizePositiveField(raw: string): string {
  if (!raw) return '';
  let cleaned = raw
    // Strip negation clauses ("No ...", "without ...", "avoid ...") completely so positive prompts never echo banned nouns
    .replace(NEGATION_CLAUSE_PATTERN, ' ')
    // Strip any bare banned terms that slipped through
    .replace(BANNED_TERM_PATTERN, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/([,.;:])\1+/g, '$1')
    .replace(/^\s*[,.;:-]+\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Clean trailing dangling punctuation/conjunctions left by stripping
  cleaned = cleaned.replace(/(?:\s+(?:and|or|with|featuring))+$/i, '').trim();
  return cleaned;
}

export function findBannedTermViolation(prompt: string): string | null {
  const negMatch = prompt.match(NEGATED_BANNED_PATTERN);
  if (negMatch) return `negated banned term "${negMatch[0]}"`;

  const noClauseMatch = prompt.match(/(?:^|[.,;]\s+)no\s+[a-z]/i);
  if (noClauseMatch) return `negation clause "${noClauseMatch[0].trim()}"`;

  const bannedMatch = prompt.match(BANNED_TERM_PATTERN);
  if (bannedMatch) return `banned term "${bannedMatch[0]}"`;

  return null;
}

export function buildNegativePromptString(): string {
  return [
    'neon purple and cyan gradients',
    'glow rings',
    'glossy 3D balloons',
    'confetti bursts',
    'chrome spheres',
    'glassmorphism',
    'Pixar or plastic characters',
    'sparkles',
    'lens flares',
    'golden swirls',
    'text walls',
    'stock-photo crowds',
    'airbrushed skin',
    'watermarks',
  ].join(', ');
}
