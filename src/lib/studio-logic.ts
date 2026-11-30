export const RENDER_TEXT_IN_IMAGE = true;

export interface ResolutionOption {
  id: string;
  platformId: PlatformId;
  platformName: string;
  label: string;
  aspectRatio: '9:16' | '1:1' | '3:4' | '16:9';
  width: number;
  height: number;
  genWidth: number;
  genHeight: number;
  defaultSelected?: boolean;
}

export type PlatformId = 'instagram' | 'whatsapp' | 'linkedin' | 'eventbrite';

export interface PlatformDefinition {
  id: PlatformId;
  name: string;
  summary: string;
  resolutions: ResolutionOption[];
}

export interface ClarificationQuestion {
  id: string;
  dimension: 'date' | 'venue' | 'tone' | 'visual_vibe' | 'audience';
  label: string;
  question: string;
  placeholder: string;
  answer: string;
  skipped: boolean;
}

export interface PaletteSwatch {
  hex: string;
  name: string;
  role: string;
}

export interface DesignDirectives {
  concept?: string;
  direction?: string;
  directionSummary?: string;
  energy?: string;
  composition: string;
  typographyHierarchy: string;
  palette: PaletteSwatch[];
  lightingTexture: string;
  negativeConstraints: string[];
  clichesStripped: string[];
}

export interface OnImageText {
  headline: string;
  dateLine: string;
  venueLine: string;
}

export interface StructuredImageFields {
  subject: string;
  composition: string;
  materials: string;
  lighting: string;
}

export interface AvoidPayload {
  palettes: string[][];
  directions: string[];
}

export interface SynthesisResult {
  title: string;
  concept?: string;
  direction?: string;
  energy?: string;
  onImageText: OnImageText;
  designDirectives: DesignDirectives;
  deSlopedPrompt: string;
  moodboardPrompt: string;
  invitationCaption: string;
  providerUsed: string;
  imageFields?: StructuredImageFields;
}

export interface RevisionEntry {
  revisionNumber: number;
  feedback: string;
  updatedPrompt: string;
  updatedCaption: string;
  moodboardUrl: string | null;
  moodboardKey?: string | null;
  seed: number;
  createdAt: string;
}

export interface GeneratedAssetItem {
  resolutionId: string;
  platform: string;
  formatLabel: string;
  aspectRatio: '9:16' | '1:1' | '3:4' | '16:9';
  width: number;
  height: number;
  imageUrl: string;
  imageKey?: string | null;
  seed: number;
  modelUsed: string;
  status: 'queued' | 'generating' | 'ready' | 'error';
  errorMessage?: string;
}

export interface StudioProjectSummary {
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  formatCount: number;
  thumbnailUrl: string | null;
}

export interface StoredProjectMessage {
  id?: string;
  clientMessageId: string;
  role: 'user' | 'assistant';
  intent?: string | null;
  content: string;
  createdAt?: string;
}

export interface StudioProjectRecord {
  id: string;
  title: string;
  rawPrompt: string;
  selectedPlatforms: string[];
  selectedResolutions: string[];
  clarifications: Array<{
    id: string;
    dimension: string;
    question: string;
    answer: string;
    skipped: boolean;
  }>;
  deSlopedPrompt: string;
  moodboardPrompt: string;
  invitationCaption: string;
  designDirectives: DesignDirectives;
  onImageText: OnImageText;
  moodboardUrl: string | null;
  moodboardKey?: string | null;
  thumbKey?: string | null;
  thumbnailUrl?: string | null;
  lockedSeed: number;
  status: string;
  createdAt: string;
  updatedAt?: string;
  revisions: RevisionEntry[];
  assets: GeneratedAssetItem[];
  messages?: StoredProjectMessage[];
}

export const PLATFORMS: PlatformDefinition[] = [
  {
    id: 'instagram',
    name: 'Instagram',
    summary: 'Stories, square feeds, and vertical editorial posts',
    resolutions: [
      {
        id: 'ig-story',
        platformId: 'instagram',
        platformName: 'Instagram',
        label: 'Story',
        aspectRatio: '9:16',
        width: 1080,
        height: 1920,
        genWidth: 768,
        genHeight: 1344,
        defaultSelected: true,
      },
      {
        id: 'ig-square',
        platformId: 'instagram',
        platformName: 'Instagram',
        label: 'Square',
        aspectRatio: '1:1',
        width: 1080,
        height: 1080,
        genWidth: 1024,
        genHeight: 1024,
        defaultSelected: true,
      },
      {
        id: 'ig-portrait',
        platformId: 'instagram',
        platformName: 'Instagram',
        label: 'Portrait',
        aspectRatio: '3:4',
        width: 1080,
        height: 1440,
        genWidth: 896,
        genHeight: 1152,
      },
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    summary: 'Status cards and clean forwardable guest invites',
    resolutions: [
      {
        id: 'wa-status',
        platformId: 'whatsapp',
        platformName: 'WhatsApp',
        label: 'Status',
        aspectRatio: '9:16',
        width: 1080,
        height: 1920,
        genWidth: 768,
        genHeight: 1344,
        defaultSelected: true,
      },
      {
        id: 'wa-card',
        platformId: 'whatsapp',
        platformName: 'WhatsApp',
        label: 'Forward Card',
        aspectRatio: '1:1',
        width: 1080,
        height: 1080,
        genWidth: 1024,
        genHeight: 1024,
      },
      {
        id: 'wa-wide',
        platformId: 'whatsapp',
        platformName: 'WhatsApp',
        label: 'Wide Banner',
        aspectRatio: '16:9',
        width: 1600,
        height: 900,
        genWidth: 1280,
        genHeight: 720,
      },
    ],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    summary: 'Announcement feeds, portrait posters, and event headers',
    resolutions: [
      {
        id: 'li-feed',
        platformId: 'linkedin',
        platformName: 'LinkedIn',
        label: 'Feed Post',
        aspectRatio: '1:1',
        width: 1200,
        height: 1200,
        genWidth: 1024,
        genHeight: 1024,
        defaultSelected: true,
      },
      {
        id: 'li-cover',
        platformId: 'linkedin',
        platformName: 'LinkedIn',
        label: 'Event Cover',
        aspectRatio: '16:9',
        width: 1920,
        height: 1080,
        genWidth: 1280,
        genHeight: 720,
      },
      {
        id: 'li-portrait',
        platformId: 'linkedin',
        platformName: 'LinkedIn',
        label: 'Vertical Post',
        aspectRatio: '3:4',
        width: 1200,
        height: 1600,
        genWidth: 896,
        genHeight: 1152,
      },
    ],
  },
  {
    id: 'eventbrite',
    name: 'Luma / Eventbrite',
    summary: 'Registration headers and social link previews',
    resolutions: [
      {
        id: 'eb-banner',
        platformId: 'eventbrite',
        platformName: 'Luma / Eventbrite',
        label: 'Event Header',
        aspectRatio: '16:9',
        width: 1600,
        height: 900,
        genWidth: 1280,
        genHeight: 720,
        defaultSelected: true,
      },
      {
        id: 'eb-square',
        platformId: 'eventbrite',
        platformName: 'Luma / Eventbrite',
        label: 'Square Cover',
        aspectRatio: '1:1',
        width: 1200,
        height: 1200,
        genWidth: 1024,
        genHeight: 1024,
      },
    ],
  },
];

export const ALL_RESOLUTIONS: ResolutionOption[] = PLATFORMS.flatMap((p) => p.resolutions);

export function getResolutionById(id: string): ResolutionOption | undefined {
  return ALL_RESOLUTIONS.find((r) => r.id === id);
}

export function getUnlockedResolutions(selectedPlatforms: PlatformId[]): ResolutionOption[] {
  return PLATFORMS.filter((p) => selectedPlatforms.includes(p.id)).flatMap((p) => p.resolutions);
}

export function togglePlatformSelection(
  selectedPlatforms: PlatformId[],
  selectedResolutions: string[],
  platformId: PlatformId,
): { platforms: PlatformId[]; resolutions: string[] } {
  const isAlreadySelected = selectedPlatforms.includes(platformId);
  const platform = PLATFORMS.find((p) => p.id === platformId);
  if (!platform) {
    return { platforms: selectedPlatforms, resolutions: selectedResolutions };
  }

  if (isAlreadySelected) {
    const platformResolutionIds = new Set(platform.resolutions.map((r) => r.id));
    return {
      platforms: selectedPlatforms.filter((id) => id !== platformId),
      resolutions: selectedResolutions.filter((id) => !platformResolutionIds.has(id)),
    };
  }

  const defaults = platform.resolutions
    .filter((r) => r.defaultSelected)
    .map((r) => r.id);
  const mergedResolutions = Array.from(new Set([...selectedResolutions, ...defaults]));

  return {
    platforms: [...selectedPlatforms, platformId],
    resolutions: mergedResolutions,
  };
}

export function toggleResolutionSelection(
  selectedResolutions: string[],
  resolutionId: string,
): string[] {
  if (selectedResolutions.includes(resolutionId)) {
    return selectedResolutions.filter((id) => id !== resolutionId);
  }
  return [...selectedResolutions, resolutionId];
}

export interface BriefValidationResult {
  valid: boolean;
  promptError?: string;
  platformError?: string;
  resolutionError?: string;
}

export function validateBriefStep(
  rawPrompt: string,
  selectedPlatforms: PlatformId[],
  selectedResolutions: string[],
): BriefValidationResult {
  const trimmed = rawPrompt.trim();
  const result: BriefValidationResult = { valid: true };

  if (trimmed.length < 10) {
    result.valid = false;
    result.promptError =
      'Describe your event in at least 10 characters so the art direction has real context.';
  }

  if (selectedPlatforms.length === 0) {
    result.valid = false;
    result.platformError = 'Select at least one target platform to unlock output resolutions.';
  } else if (selectedResolutions.length === 0) {
    result.valid = false;
    result.resolutionError = 'Check at least one resolution format to generate.';
  }

  return result;
}

export function buildClarificationPayload(
  questions: ClarificationQuestion[],
): Array<{ dimension: string; question: string; answer: string }> {
  return questions
    .filter((q) => !q.skipped && q.answer.trim().length > 0)
    .map((q) => ({
      dimension: q.dimension,
      question: q.question,
      answer: q.answer.trim(),
    }));
}

export function shouldSkipClarificationStep(questions: ClarificationQuestion[]): boolean {
  return questions.length === 0;
}

export function sanitizeDownloadFilename(
  title: string,
  platform: string,
  formatLabel: string,
  aspectRatio: string,
): string {
  const slugify = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'invite';

  const ratioSlug = aspectRatio.replace(':', 'x');
  return `${slugify(title)}-${slugify(platform)}-${slugify(formatLabel)}-${ratioSlug}.png`;
}

export function isSafeImageUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('/api/local-assets/')) return true;
  if (trimmed.startsWith('data:image/png;base64,')) return true;
  if (trimmed.startsWith('data:image/jpeg;base64,')) return true;
  if (trimmed.startsWith('data:image/webp;base64,')) return true;
  if (trimmed.startsWith('data:image/svg+xml;base64,')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function generateDeterministicSeed(seedSource: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seedSource.length; i += 1) {
    hash ^= seedSource.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 899999) + 100000;
}

const ALLOWED_POLLINATIONS_HOSTS = new Set([
  'gen.pollinations.ai',
  'image.pollinations.ai',
]);

export function buildPollinationsImageUrl(params: {
  baseUrl?: string;
  prompt: string;
  model: string;
  width: number;
  height: number;
  seed: number;
  referenceImageUrl?: string;
  negativePrompt?: string | null;
}): string {
  const rawBase = (params.baseUrl || 'https://gen.pollinations.ai').replace(/\/+$/, '');
  const parsedBase = new URL(rawBase);
  if (parsedBase.protocol !== 'https:' || !ALLOWED_POLLINATIONS_HOSTS.has(parsedBase.hostname)) {
    throw new Error(`Disallowed Pollinations host: ${parsedBase.hostname}`);
  }

  const encodedPrompt = encodeURIComponent(params.prompt.slice(0, 1400));
  const pathPrefix = parsedBase.hostname === 'gen.pollinations.ai' ? '/image/' : '/prompt/';
  const url = new URL(`${parsedBase.origin}${pathPrefix}${encodedPrompt}`);

  url.searchParams.set('model', params.model);
  url.searchParams.set('width', String(Math.round(params.width)));
  url.searchParams.set('height', String(Math.round(params.height)));
  url.searchParams.set('seed', String(Math.round(params.seed)));
  url.searchParams.set('nologo', 'true');

  if (params.negativePrompt && params.negativePrompt.trim()) {
    url.searchParams.set('negative_prompt', params.negativePrompt.trim().slice(0, 500));
  }

  if (params.referenceImageUrl) {
    try {
      const ref = new URL(params.referenceImageUrl);
      if (ref.protocol === 'https:' && ALLOWED_POLLINATIONS_HOSTS.has(ref.hostname)) {
        url.searchParams.set('image', params.referenceImageUrl);
      }
    } catch {
      // Ignore non-URL reference
    }
  }

  return url.toString();
}
