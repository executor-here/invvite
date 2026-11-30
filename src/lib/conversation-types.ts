import { formatDimensionLabel } from './drafting-progress';
import type { StudioProjectRecord } from './studio-logic';

export interface StepDetailItem {
  label: string;
  value: string;
}

export interface UserMessageEntry {
  id: string;
  clientMessageId?: string;
  kind: 'user';
  text: string;
  meta?: string;
  intent?: string | null;
}

export interface StepProgressEntry {
  id: string;
  kind: 'step';
  title: string;
  status: 'running' | 'done' | 'error';
  summary?: string;
  details: StepDetailItem[];
  swatches?: string[];
  defaultExpanded?: boolean;
}

export interface AssistantMessageEntry {
  id: string;
  clientMessageId?: string;
  kind: 'assistant';
  text: string;
  subtitle?: string;
  intent?: string | null;
  actionHint?: 'approve_or_revise' | 'outputs_ready';
}

export interface ClarificationCardEntry {
  id: string;
  kind: 'clarification';
  providerUsed: string;
  submitted: boolean;
}

export type ConversationEntry =
  | UserMessageEntry
  | StepProgressEntry
  | AssistantMessageEntry
  | ClarificationCardEntry;

export const HOME_GREETINGS: string[] = [
  "So, when's the next event?",
];

export const ROTATING_SAMPLE_PROMPTS: string[] = [
  'Candlelit ceramicists supper club for 24 guests next Thursday at 7:30pm in Shoreditch — warm uncoated cotton paper feel...',
  'Opening night for Structural Light, an architectural concrete photography exhibition at CMA London on Oct 17, 18:30–21:00...',
  'Late-night Japanese jazz vinyl listening session this Saturday at Studio Kissa — warm walnut wood, tungsten glow, phones away...',
  'Autumn natural wine & small-plates salon in a Lisbon courtyard on Nov 12 at 8pm — quiet editorial serif typography, stone palette...',
  'Design founders breakfast briefing in SoHo next Tuesday at 9am — crisp Swiss grid, monochrome charcoal ink on archival paper...',
];

export const DEV_STARTER_BRIEFS = [
  {
    id: 'incomplete',
    label: 'Incomplete brief',
    note: 'TRIGGERS CLARIFICATION',
    prompt: 'Hosting a creative dinner for friends soon. Want a cool invitation for social media.',
  },
  {
    id: 'complete',
    label: 'Complete brief',
    note: 'SKIPS CLARIFICATION',
    prompt:
      'Intimate autumn supper club for 24 independent ceramicists and chefs on Thursday, November 14 at 7:30 PM at Atelier Yard, Shoreditch. Warm candlelit editorial tone, uncoated linen paper feel, olive and charcoal palette, minimal serif typography.',
  },
] as const;

export function buildHistoryThreadFromProject(project: StudioProjectRecord): ConversationEntry[] {
  if (project.messages && project.messages.length > 0) {
    return project.messages.map((msg, idx) => {
      if (msg.role === 'user') {
        return {
          id: `persisted-user-${msg.clientMessageId || idx}`,
          clientMessageId: msg.clientMessageId,
          kind: 'user' as const,
          text: msg.content,
          intent: msg.intent ?? null,
        };
      }
      return {
        id: `persisted-assistant-${msg.clientMessageId || idx}`,
        clientMessageId: msg.clientMessageId,
        kind: 'assistant' as const,
        text: msg.content,
        intent: msg.intent ?? null,
        actionHint:
          idx === project.messages!.length - 1 && project.assets.length > 0
            ? 'outputs_ready'
            : undefined,
      };
    });
  }

  const entries: ConversationEntry[] = [];

  entries.push({
    id: `hist-user-${project.id}`,
    kind: 'user',
    text: project.rawPrompt,
    meta: `${project.assets.length} ${project.assets.length === 1 ? 'format' : 'formats'} · Seed ${project.lockedSeed}`,
  });

  if (project.clarifications && project.clarifications.length > 0) {
    const answered = project.clarifications.filter((c) => !c.skipped && c.answer.trim());
    entries.push({
      id: `hist-clarify-${project.id}`,
      kind: 'step',
      title: 'Clarified event essentials',
      status: 'done',
      summary: `${answered.length} of ${project.clarifications.length} answered`,
      details: project.clarifications.map((c) => ({
        label: formatDimensionLabel(c.dimension),
        value: c.skipped || !c.answer.trim() ? 'Skipped' : c.answer.trim(),
      })),
    });
  } else {
    entries.push({
      id: `hist-clarify-skip-${project.id}`,
      kind: 'step',
      title: 'Evaluated brief essentials',
      status: 'done',
      summary: 'Complete brief — skipped clarification',
      details: [
        {
          label: 'Decision',
          value: 'Date, venue, tone, visual vibe, and audience were present in the initial note.',
        },
      ],
    });
  }

  const swatches = project.designDirectives?.palette?.length
    ? project.designDirectives.palette.map((s) => s.hex)
    : undefined;

  entries.push({
    id: `hist-synth-${project.id}`,
    kind: 'step',
    title: 'Synthesized print direction via sys.md',
    status: 'done',
    summary: `Seed ${project.lockedSeed}`,
    swatches,
    details: [
      ...(project.designDirectives?.concept
        ? [{ label: 'Concept', value: project.designDirectives.concept }]
        : []),
      ...(project.designDirectives?.direction
        ? [
            {
              label: 'Direction',
              value: project.designDirectives.energy
                ? `${project.designDirectives.direction} · ${project.designDirectives.energy} energy`
                : project.designDirectives.direction,
            },
          ]
        : []),
      ...(project.designDirectives?.typographyHierarchy
        ? [{ label: 'Typography', value: project.designDirectives.typographyHierarchy }]
        : []),
      ...(project.designDirectives?.composition
        ? [{ label: 'Composition', value: project.designDirectives.composition }]
        : []),
      ...(project.designDirectives?.clichesStripped?.length
        ? [
            {
              label: 'Stripped AI clichés',
              value: project.designDirectives.clichesStripped.join(' · '),
            },
          ]
        : []),
    ],
  });

  entries.push({
    id: `hist-assistant-mb-${project.id}`,
    kind: 'assistant',
    text: `Prepared the direction for "${project.title}" and rendered the initial moodboard.`,
  });

  for (const rev of project.revisions || []) {
    entries.push({
      id: `hist-rev-user-${project.id}-${rev.revisionNumber}`,
      kind: 'user',
      text: rev.feedback,
      meta: `Moodboard revision ${rev.revisionNumber}`,
    });
    entries.push({
      id: `hist-rev-step-${project.id}-${rev.revisionNumber}`,
      kind: 'step',
      title: `Applied moodboard revision ${rev.revisionNumber}`,
      status: 'done',
      summary: `Updated seed ${rev.seed}`,
      details: [
        { label: 'Feedback applied', value: rev.feedback },
        { label: 'Updated seed', value: String(rev.seed) },
      ],
    });
  }

  entries.push({
    id: `hist-final-step-${project.id}`,
    kind: 'step',
    title: `Generated ${project.assets.length} multi-resolution ${project.assets.length === 1 ? 'format' : 'formats'}`,
    status: 'done',
    summary: `Anchored to seed ${project.lockedSeed}`,
    details: project.assets.map((asset) => ({
      label: `${asset.platform} ${asset.formatLabel}`,
      value: `${asset.aspectRatio} · ${asset.width}×${asset.height}px`,
    })),
  });

  entries.push({
    id: `hist-final-assistant-${project.id}`,
    kind: 'assistant',
    text: 'Your invitation formats and wording are ready on the right. Download PNGs, edit the wording, or request a revision.',
    actionHint: 'outputs_ready',
  });

  return entries;
}
