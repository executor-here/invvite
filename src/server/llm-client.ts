import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ALL_RESOLUTIONS,
  generateDeterministicSeed,
  type ClarificationQuestion,
  type SynthesisResult,
} from '../lib/studio-logic.ts';
import { jitter, parseRetryAfter } from './backoff.ts';
import { buildCalendarContextBlock } from './calendar-context.ts';
import { SYS_PROMPT_TEXT } from './sys-prompt-data.ts';
import {
  normalizeSynthesis,
  parseSynthesis,
  SynthesisFailedError,
  type AvoidSpec,
  type StructuredSynthesis,
} from './synthesis-schema.ts';

export function getSysPromptText(): string {
  return SYS_PROMPT_TEXT;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function formatUpstreamError(error: unknown, fallback: string): string {
  if (error instanceof SynthesisFailedError) {
    return error.message;
  }
  const raw = error instanceof Error ? error.message : String(error || '');
  if (/AbortError|This operation was aborted|timed out/i.test(raw)) {
    return 'The AI request took too long to respond. Please try again.';
  }
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return 'The AI service is temporarily experiencing high demand. Please try again in a moment.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate_limit/i.test(raw)) {
    return 'API rate limit reached. Please wait a few seconds and try again.';
  }
  if (/401|403|API_KEY_INVALID|PERMISSION_DENIED|invalid_api_key/i.test(raw)) {
    return 'API key authentication failed. Check Settings > Secrets for your configured key.';
  }
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed.error?.message) return parsed.error.message;
    } catch {
      // Fall through
    }
  }
  return raw.slice(0, 220) || fallback;
}

let groqCooldownUntil = 0;

function isRealKey(value: string | undefined): boolean {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  return !/^(MY_|YOUR_|PLACEHOLDER)/i.test(trimmed);
}

const ALLOWED_GROQ_HOSTS = new Set(['api.groq.com']);

function resolveGroqEndpoint(): string {
  const rawBase = (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(
    /\/+$/,
    '',
  );
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol === 'https:' && ALLOWED_GROQ_HOSTS.has(parsed.hostname)) {
      return `${parsed.origin}${parsed.pathname}/chat/completions`;
    }
  } catch {
    // Fall back to default official Groq endpoint
  }
  return 'https://api.groq.com/openai/v1/chat/completions';
}

type ProviderKind = 'groq' | 'gemini';

async function callGroqRawText(
  systemPrefix: string,
  userMessage: string,
): Promise<{ rawText: string; provider: string; kind: ProviderKind } | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!isRealKey(apiKey)) return null;
  if (Date.now() < groqCooldownUntil) return null;

  const endpoint = resolveGroqEndpoint();
  const model = process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrefix },
          { role: 'user', content: userMessage },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (response.status === 401 || response.status === 403) {
        groqCooldownUntil = Date.now() + jitter(10 * 60 * 1000);
      } else if (response.status === 429 || response.status >= 500) {
        const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        groqCooldownUntil = Date.now() + jitter(retryAfterMs ?? 30_000);
      }
      throw new Error(`Groq API returned ${response.status}: ${errText.slice(0, 220)}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Groq API returned an empty response.');
    }

    return { rawText: content, provider: `Groq (${model})`, kind: 'groq' };
  } catch (error) {
    if (Date.now() >= groqCooldownUntil) {
      groqCooldownUntil = Date.now() + jitter(15_000);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGeminiRawText(params: {
  systemInstruction: string;
  userTask: string;
  responseSchema?: Record<string, unknown>;
}): Promise<{ rawText: string; provider: string; kind: ProviderKind }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('No LLM API key is configured on the server.');
  }

  const attempts: Array<{
    model: string;
    label: string;
    useLowThinking: boolean;
    useSchema: boolean;
    timeoutMs: number;
  }> = [
    {
      model: 'gemini-4-hydrogen',
      label: 'Gemini 4 Hydrogen',
      useLowThinking: true,
      useSchema: true,
      timeoutMs: 20_000,
    },
    {
      model: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash Lite',
      useLowThinking: false,
      useSchema: false,
      timeoutMs: 25_000,
    },
    {
      model: 'gemini-4-neon',
      label: 'Gemini 4 Neon',
      useLowThinking: true,
      useSchema: true,
      timeoutMs: 30_000,
    },
  ];

  let lastError: unknown = null;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 300 * i));
    }

    try {
      const config: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        maxOutputTokens: 2400,
        abortSignal: AbortSignal.timeout(attempt.timeoutMs),
      };
      if (attempt.useSchema && params.responseSchema) {
        config.responseSchema = params.responseSchema;
      }
      if (attempt.useLowThinking) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.userTask,
        config,
      });

      return { rawText: response.text || '{}', provider: attempt.label, kind: 'gemini' };
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`Gemini attempt (${attempt.model}) failed:`, msg.slice(0, 180));
      const isBadApiKey = /API_KEY_INVALID|invalid api key/i.test(msg);
      if (isBadApiKey) {
        throw error;
      }
    }
  }

  throw lastError || new Error('LLM request failed after retries.');
}

async function callLlmRawWithFallback(params: {
  systemInstruction: string;
  userTask: string;
  responseSchema?: Record<string, unknown>;
  preferredProvider?: ProviderKind;
}): Promise<{ rawText: string; provider: string; kind: ProviderKind }> {
  let primaryError: unknown = null;

  const tryGroq = async () => {
    if (isRealKey(process.env.GROQ_API_KEY) && Date.now() >= groqCooldownUntil) {
      return await callGroqRawText(params.systemInstruction, params.userTask);
    }
    return null;
  };

  const tryGemini = async () => {
    if (isRealKey(process.env.GEMINI_API_KEY)) {
      return await callGeminiRawText(params);
    }
    return null;
  };

  const order: Array<() => Promise<{ rawText: string; provider: string; kind: ProviderKind } | null>> =
    params.preferredProvider === 'gemini' ? [tryGemini, tryGroq] : [tryGroq, tryGemini];

  for (const runner of order) {
    try {
      const result = await runner();
      if (result) return result;
    } catch (error) {
      if (!primaryError) primaryError = error;
      console.warn(
        'LLM provider attempt failed, trying fallback:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  throw primaryError || new Error('No LLM API key is configured on the server.');
}

async function callLlmWithFallback<T>(params: {
  systemInstruction: string;
  userTask: string;
  responseSchema: Record<string, unknown>;
}): Promise<{ data: T; provider: string }> {
  const result = await callLlmRawWithFallback(params);
  const parsed = JSON.parse(extractJsonObject(result.rawText)) as T;
  return { data: parsed, provider: result.provider };
}

function sanitizeClarificationQuestion(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const firstQuestionIdx = collapsed.indexOf('?');
  if (firstQuestionIdx > 8 && firstQuestionIdx <= 170) {
    return collapsed.slice(0, firstQuestionIdx + 1).trim();
  }
  const firstPeriodIdx = collapsed.indexOf('. ');
  if (firstPeriodIdx > 12 && firstPeriodIdx <= 160) {
    return collapsed.slice(0, firstPeriodIdx + 1).trim();
  }
  if (collapsed.length <= 160) return collapsed;
  return `${collapsed.slice(0, 157).replace(/[,\s;:-]+$/, '')}…`;
}

export async function runClarification(
  rawPrompt: string,
  targetPlatforms: string[],
): Promise<{ questions: ClarificationQuestion[]; providerUsed: string }> {
  const sysPrefix = getSysPromptText();
  const calendarContext = buildCalendarContextBlock([rawPrompt]);
  const userTask = [
    'TASK: Evaluate the user event prompt for the 5 critical invitation dimensions: date, venue, tone, visual_vibe, audience.',
    'Return clarifying questions ONLY for dimensions that are genuinely missing or vague. If the prompt already covers all 5 clearly, return {"questions": []}.',
    'Limit to at most 4 questions. Each question MUST be a single short sentence under 18 words. Never repeat yourself or combine multiple questions into one field.',
    calendarContext,
    `Target platforms: ${targetPlatforms.join(', ')}`,
    `Raw event prompt: """${rawPrompt}"""`,
    'Respond strictly as JSON: { "questions": [{ "id": "q-date", "dimension": "date|venue|tone|visual_vibe|audience", "label": "Short 2-word label", "question": "One concise sentence ending with ?", "placeholder": "Short example answer" }] }',
  ].join('\n\n');

  let providerUsed = 'Groq (openai/gpt-oss-120b)';
  let rawQuestions: Array<{
    id?: string;
    dimension?: string;
    label?: string;
    question?: string;
    placeholder?: string;
  }> = [];

  try {
    const llmResult = await callLlmWithFallback<{ questions?: typeof rawQuestions }>({
      systemInstruction: sysPrefix,
      userTask,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                dimension: { type: Type.STRING },
                label: { type: Type.STRING },
                question: { type: Type.STRING },
                placeholder: { type: Type.STRING },
              },
            },
          },
        },
      },
    });
    rawQuestions = Array.isArray(llmResult.data.questions) ? llmResult.data.questions : [];
    providerUsed = llmResult.provider;
  } catch (error) {
    console.error('Clarification LLM error:', error);
    throw new Error(formatUpstreamError(error, 'Clarification request failed.'));
  }

  const validDimensions = new Set(['date', 'venue', 'tone', 'visual_vibe', 'audience']);
  const seenDimensions = new Set<string>();
  const normalized: ClarificationQuestion[] = [];

  for (let index = 0; index < rawQuestions.length && normalized.length < 4; index += 1) {
    const q = rawQuestions[index];
    if (typeof q?.question !== 'string') continue;
    const cleanQuestion = sanitizeClarificationQuestion(q.question);
    if (!cleanQuestion) continue;

    const dim = validDimensions.has(String(q.dimension))
      ? (q.dimension as ClarificationQuestion['dimension'])
      : 'visual_vibe';
    if (seenDimensions.has(dim)) continue;
    seenDimensions.add(dim);

    normalized.push({
      id: q.id?.trim().slice(0, 32) || `q-${dim}-${index + 1}`,
      dimension: dim,
      label: (q.label?.trim() || dim.replace('_', ' ')).slice(0, 36),
      question: cleanQuestion,
      placeholder: (q.placeholder?.trim() || 'Add your detail or skip...').slice(0, 84),
      answer: '',
      skipped: false,
    });
  }

  return { questions: normalized, providerUsed };
}

const STRUCTURED_SYNTHESIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  required: [
    'title',
    'concept',
    'energy',
    'printDirection',
    'palette',
    'onImageText',
    'image',
    'caption',
  ],
  properties: {
    title: { type: Type.STRING },
    concept: { type: Type.STRING },
    energy: { type: Type.STRING },
    printDirection: { type: Type.STRING },
    palette: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    onImageText: {
      type: Type.OBJECT,
      required: ['headline', 'dateLine', 'venue'],
      properties: {
        headline: { type: Type.STRING },
        dateLine: { type: Type.STRING },
        venue: { type: Type.STRING },
      },
    },
    image: {
      type: Type.OBJECT,
      required: ['subject', 'composition', 'materials', 'lighting'],
      properties: {
        subject: { type: Type.STRING },
        composition: { type: Type.STRING },
        materials: { type: Type.STRING },
        lighting: { type: Type.STRING },
      },
    },
    caption: { type: Type.STRING },
  },
};

function formatAvoidBlock(avoid?: AvoidSpec): string {
  if (!avoid) return '';
  const parts: string[] = [];
  if (avoid.palettes.length > 0) {
    parts.push(
      `Previously used palettes: ${avoid.palettes.map((p) => `[${p.join(', ')}]`).join('; ')}`,
    );
  }
  if (avoid.directions.length > 0) {
    parts.push(`Previously used directions: ${avoid.directions.join(' | ')}`);
  }
  if (parts.length === 0) return '';
  return `ANTI-REPETITION: Do not reuse or closely resemble these palettes/directions:\n${parts.join('\n')}`;
}

export interface SynthesisRunResult {
  synthesis: SynthesisResult;
  structured: StructuredSynthesis;
  lockedSeed: number;
}

export async function runDeSlopSynthesis(
  rawPrompt: string,
  clarifications: Array<{ dimension: string; question: string; answer: string }>,
  targetFormats: string[],
  options?: { avoid?: AvoidSpec; today?: Date; lockedSeed?: number },
): Promise<SynthesisRunResult> {
  const sysPrefix = getSysPromptText();
  const answersBlock =
    clarifications.length > 0
      ? clarifications
          .map((c) => `- [${c.dimension}] ${c.question} -> ${c.answer}`)
          .join('\n')
      : 'None (prompt was self-contained or user skipped optional clarifications).';

  const briefTexts = [rawPrompt, ...clarifications.map((c) => c.answer)];
  const calendarContext = buildCalendarContextBlock(briefTexts, options?.today);
  const avoidBlock = formatAvoidBlock(options?.avoid);

  const userTask = [
    'TASK: Follow sys.md strictly to synthesize structured fields ONLY (do NOT write full image prompts — the server compiles prompts from your fields).',
    calendarContext,
    ...(avoidBlock ? [avoidBlock] : []),
    'Return ONLY valid JSON with these exact keys and bounds:',
    '- "title": string (1..80 chars)',
    '- "concept": string (1..200 chars, one clear sentence)',
    '- "energy": strictly one of "quiet" | "warm" | "loud"',
    '- "printDirection": string (1..200 chars, chosen print medium & typographic voice from sys.md)',
    '- "palette": array of 3 to 4 uppercase #RRGGBB hex codes in strict order [ground, ink, accent, optional accent2]. Ground and ink MUST have WCAG contrast >= 4.5:1. Never use cream+olive or neon colors.',
    '- "onImageText": { "headline": string (1..60 chars), "dateLine": string (1..40 chars, authoritative weekday from calendar context), "venue": string (1..40 chars) }',
    '- "image": { "subject": string (1..160 chars, positive description only), "composition": string (1..160 chars), "materials": string (1..120 chars), "lighting": string (1..120 chars) }. NEVER write "No ...", "without ...", or banned visual tropes in these positive fields.',
    '- "caption": string (1..1200 chars, human host invitation wording with formatted details)',
    `Selected target outputs: ${targetFormats.join(', ')}`,
    `Raw event prompt: """${rawPrompt}"""`,
    `Non-skipped clarifications:\n${answersBlock}`,
    'Respond strictly as JSON matching the schema above.',
  ].join('\n\n');

  const seedBase =
    options?.lockedSeed ?? generateDeterministicSeed(`${rawPrompt}:${Date.now()}`);

  try {
    const llmResult = await callLlmRawWithFallback({
      systemInstruction: sysPrefix,
      userTask,
      responseSchema: STRUCTURED_SYNTHESIS_RESPONSE_SCHEMA,
    });

    const parsed = await parseSynthesis(llmResult.rawText, {
      lockedSeed: seedBase,
      avoidPalettes: options?.avoid?.palettes,
      repairFn: async ({ invalidJson, issues }) => {
        const repairPrompt = [
          'The JSON below failed schema validation. Fix ONLY the invalid fields and return corrected JSON only matching the exact schema.',
          `Validation issues: ${issues}`,
          `Invalid JSON:\n${invalidJson}`,
        ].join('\n\n');
        const repairRes = await callLlmRawWithFallback({
          systemInstruction: sysPrefix,
          userTask: repairPrompt,
          responseSchema: STRUCTURED_SYNTHESIS_RESPONSE_SCHEMA,
          preferredProvider: llmResult.kind,
        });
        return repairRes.rawText;
      },
    });

    const lockedSeed =
      options?.lockedSeed ??
      generateDeterministicSeed(`${parsed.data.title}:${rawPrompt}:${Date.now()}`);
    const normalized = normalizeSynthesis(parsed.data, {
      briefTexts,
      lockedSeed,
      providerUsed: llmResult.provider,
      today: options?.today,
      avoidPalettes: options?.avoid?.palettes,
    });

    return {
      synthesis: normalized.synthesis,
      structured: normalized.structured,
      lockedSeed,
    };
  } catch (error) {
    if (error instanceof SynthesisFailedError) {
      throw error;
    }
    console.error('Synthesis LLM error:', error);
    throw new Error(formatUpstreamError(error, 'De-slop synthesis failed.'));
  }
}

export async function runPromptRevision(
  current: SynthesisResult,
  feedback: string,
  targetFormats: string[],
  options?: { avoid?: AvoidSpec; today?: Date; lockedSeed?: number },
): Promise<SynthesisRunResult> {
  const sysPrefix = getSysPromptText();
  const briefTexts = [
    feedback,
    current.onImageText?.dateLine || '',
    current.invitationCaption || '',
  ];
  const calendarContext = buildCalendarContextBlock(briefTexts, options?.today);
  const avoidBlock = formatAvoidBlock(options?.avoid);

  const currentSnapshot = {
    title: current.title,
    concept: current.concept,
    energy: current.energy,
    printDirection: current.direction,
    palette: current.designDirectives.palette.map((p) => p.hex),
    onImageText: {
      headline: current.onImageText.headline,
      dateLine: current.onImageText.dateLine,
      venue: current.onImageText.venueLine,
    },
    image: current.imageFields ?? {
      subject: current.concept || current.title,
      composition: current.designDirectives.composition,
      materials: current.designDirectives.lightingTexture,
      lighting: 'Even studio daylight',
    },
    caption: current.invitationCaption,
  };

  const userTask = [
    'TASK: Revise the current structured invitation fields decisively based on the user feedback while strictly following sys.md. Return FIELDS ONLY (never finished image prompts).',
    calendarContext,
    ...(avoidBlock ? [avoidBlock] : []),
    `Target outputs: ${targetFormats.join(', ')}`,
    `Current structured spec:\n${JSON.stringify(currentSnapshot)}`,
    `User revision feedback: """${feedback}"""`,
    'Return ONLY valid JSON with exact keys: title (1..80), concept (1..200), energy ("quiet"|"warm"|"loud"), printDirection (1..200), palette (3..4 #RRGGBB hexes [ground, ink, accent, accent2?] with ground/ink contrast >= 4.5, no cream+olive, no neon), onImageText ({ headline 1..60, dateLine 1..40, venue 1..40 }), image ({ subject 1..160, composition 1..160, materials 1..120, lighting 1..120 } — positive descriptions only, no "No ..." clauses), caption (1..1200).',
  ].join('\n\n');

  const seedBase =
    options?.lockedSeed ?? generateDeterministicSeed(`${current.title}:${feedback}:${Date.now()}`);

  try {
    const llmResult = await callLlmRawWithFallback({
      systemInstruction: sysPrefix,
      userTask,
      responseSchema: STRUCTURED_SYNTHESIS_RESPONSE_SCHEMA,
    });

    const parsed = await parseSynthesis(llmResult.rawText, {
      lockedSeed: seedBase,
      avoidPalettes: options?.avoid?.palettes,
      repairFn: async ({ invalidJson, issues }) => {
        const repairPrompt = [
          'The revised JSON below failed schema validation. Fix ONLY the invalid fields and return corrected JSON only.',
          `Validation issues: ${issues}`,
          `Invalid JSON:\n${invalidJson}`,
        ].join('\n\n');
        const repairRes = await callLlmRawWithFallback({
          systemInstruction: sysPrefix,
          userTask: repairPrompt,
          responseSchema: STRUCTURED_SYNTHESIS_RESPONSE_SCHEMA,
          preferredProvider: llmResult.kind,
        });
        return repairRes.rawText;
      },
    });

    const lockedSeed =
      options?.lockedSeed ??
      generateDeterministicSeed(`${parsed.data.title}:${feedback}:${Date.now()}`);
    // Reconcile against feedback first (if user changed date in feedback); otherwise preserve calendar accuracy
    const normalized = normalizeSynthesis(parsed.data, {
      briefTexts: [feedback],
      lockedSeed,
      providerUsed: llmResult.provider,
      today: options?.today,
      avoidPalettes: options?.avoid?.palettes,
    });

    return {
      synthesis: normalized.synthesis,
      structured: normalized.structured,
      lockedSeed,
    };
  } catch (error) {
    if (error instanceof SynthesisFailedError) {
      throw error;
    }
    console.error('Revision LLM error:', error);
    throw new Error(formatUpstreamError(error, 'Could not apply revision feedback.'));
  }
}

export type StudioChatIntent =
  | 'text_reply'
  | 'revise_current'
  | 'generate_new_invite'
  | 'export_formats';

export interface StudioChatResult {
  intent: StudioChatIntent;
  reply: string;
  updatedCaption?: string;
  revisionFeedback?: string;
  newInviteBrief?: string;
  requestedResolutionIds?: string[];
  providerUsed: string;
}

const VALID_RESOLUTION_IDS = new Set(ALL_RESOLUTIONS.map((r) => r.id));

const STUDIO_CHAT_SCHEMA = {
  type: Type.OBJECT,
  required: ['intent', 'reply'],
  properties: {
    intent: { type: Type.STRING },
    reply: { type: Type.STRING },
    updatedCaption: { type: Type.STRING },
    revisionFeedback: { type: Type.STRING },
    newInviteBrief: { type: Type.STRING },
    requestedResolutionIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
};

export async function runStudioChatTurn(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  currentSynthesis: SynthesisResult | null;
  selectedResolutions: string[];
  hasExports: boolean;
  avoid?: AvoidSpec;
}): Promise<StudioChatResult> {
  const sysPrefix = getSysPromptText();
  const calendarContext = buildCalendarContextBlock([
    params.message,
    params.currentSynthesis?.onImageText?.dateLine || '',
  ]);
  const avoidBlock = formatAvoidBlock(params.avoid);

  const availableFormats = ALL_RESOLUTIONS.map(
    (r) => `${r.id} (${r.platformName} ${r.label} ${r.aspectRatio})`,
  ).join(', ');

  const recentHistory = params.history
    .slice(-10)
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Invvite'}: ${turn.text}`)
    .join('\n');

  const currentContext = params.currentSynthesis
    ? JSON.stringify({
        title: params.currentSynthesis.title,
        concept: params.currentSynthesis.concept,
        direction: params.currentSynthesis.direction,
        energy: params.currentSynthesis.energy,
        onImageText: params.currentSynthesis.onImageText,
        palette: params.currentSynthesis.designDirectives.palette,
        invitationCaption: params.currentSynthesis.invitationCaption,
        selectedResolutions: params.selectedResolutions,
        hasExports: params.hasExports,
      })
    : 'No invitation has been synthesized yet.';

  const userTask = [
    'TASK: You are Invvite, the studio art director and editorial assistant in an ongoing conversation with the user.',
    'Classify the user message into ONE intent and respond strictly as JSON:',
    '- "text_reply": Use for normal questions, printing/paper/design advice, event wording questions, caption rewrites, or general conversation that does NOT ask to render or regenerate artwork. Write a clear, concise, grounded answer in "reply". If the user asked to rewrite or adjust the invitation caption/wording only, ALSO put the full updated caption in "updatedCaption".',
    '- "revise_current": Use ONLY when the user wants to change the visual artwork, style, palette, typography, headline, date, or venue on the CURRENT invitation (and current invitation exists). Put a short 1-sentence confirmation in "reply" and the exact adjustment instructions in "revisionFeedback".',
    '- "generate_new_invite": Use when the user asks to create a NEW or ADDITIONAL invitation image for another event, a follow-up event (like an afterparty, brunch, save-the-date), or a fresh design from scratch. Put a short 1-sentence confirmation in "reply" and the complete brief for the new invite in "newInviteBrief".',
    '- "export_formats": Use when the user asks to generate/render final images or additional platform sizes/formats (e.g. WhatsApp, LinkedIn, Luma, Instagram Story/Portrait/Square) for the CURRENT invitation without changing its visual concept. Put a short 1-sentence confirmation in "reply", and list any specific matching format IDs from the available formats list in "requestedResolutionIds" (or empty array to export currently selected formats).',
    `Available format IDs: ${availableFormats}`,
    calendarContext,
    ...(avoidBlock ? [avoidBlock] : []),
    `Current invitation context:\n${currentContext}`,
    recentHistory ? `Recent conversation:\n${recentHistory}` : 'Recent conversation: (none)',
    `Latest user message: """${params.message}"""`,
    'Respond strictly as JSON with keys: { "intent": "text_reply|revise_current|generate_new_invite|export_formats", "reply": "...", "updatedCaption": "", "revisionFeedback": "", "newInviteBrief": "", "requestedResolutionIds": [] }',
  ].join('\n\n');

  try {
    const llmResult = await callLlmWithFallback<{
      intent?: string;
      reply?: string;
      updatedCaption?: string;
      revisionFeedback?: string;
      newInviteBrief?: string;
      requestedResolutionIds?: unknown;
    }>({
      systemInstruction: sysPrefix,
      userTask,
      responseSchema: STUDIO_CHAT_SCHEMA,
    });

    const rawIntent = String(llmResult.data.intent || 'text_reply').trim();
    const validIntents = new Set<StudioChatIntent>([
      'text_reply',
      'revise_current',
      'generate_new_invite',
      'export_formats',
    ]);
    let intent: StudioChatIntent = validIntents.has(rawIntent as StudioChatIntent)
      ? (rawIntent as StudioChatIntent)
      : 'text_reply';

    if (!params.currentSynthesis && (intent === 'revise_current' || intent === 'export_formats')) {
      intent = 'generate_new_invite';
    }

    const requestedResolutionIds = Array.isArray(llmResult.data.requestedResolutionIds)
      ? llmResult.data.requestedResolutionIds
          .map(String)
          .filter((id) => VALID_RESOLUTION_IDS.has(id))
          .slice(0, 8)
      : [];

    const reply =
      String(llmResult.data.reply || '').trim() ||
      (intent === 'text_reply'
        ? 'Happy to help — let me know what you would like to adjust or explore next.'
        : 'Got it — starting that now.');

    const updatedCaption =
      typeof llmResult.data.updatedCaption === 'string' && llmResult.data.updatedCaption.trim()
        ? llmResult.data.updatedCaption.trim().slice(0, 4000)
        : undefined;

    const revisionFeedback =
      typeof llmResult.data.revisionFeedback === 'string' && llmResult.data.revisionFeedback.trim()
        ? llmResult.data.revisionFeedback.trim().slice(0, 1000)
        : undefined;

    const newInviteBrief =
      typeof llmResult.data.newInviteBrief === 'string' && llmResult.data.newInviteBrief.trim()
        ? llmResult.data.newInviteBrief.trim().slice(0, 2000)
        : undefined;

    return {
      intent,
      reply,
      updatedCaption,
      revisionFeedback,
      newInviteBrief,
      requestedResolutionIds,
      providerUsed: llmResult.provider,
    };
  } catch (error) {
    console.error('Studio chat LLM error:', error);
    throw new Error(formatUpstreamError(error, 'Could not respond right now. Please try again.'));
  }
}
