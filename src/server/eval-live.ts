import fs from 'node:fs';
try {
  process.loadEnvFile?.();
} catch {
  // .env is optional
}
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio } from '../lib/contrast.ts';
import { findBannedTermViolation } from './banned-terms.ts';
import { formatDateLine } from './calendar-context.ts';
import { runDeSlopSynthesis } from './llm-client.ts';
import { isCreamAndOlivePalette, isNeonColor } from './palettes.ts';
import { compilePrompt, MAX_COMPILED_PROMPT_LENGTH } from './prompt-compiler.ts';

interface GoldenBrief {
  id: string;
  label: string;
  today: string;
  brief: string;
  expectedDateIso: string | null;
  expectedDateLine: string | null;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIEFS: GoldenBrief[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__', 'golden-briefs.json'), 'utf-8'),
);

async function main() {
  const results: Array<{ id: string; label: string; status: 'PASS' | 'FAIL'; reason: string }> = [];

  for (const brief of BRIEFS) {
    const errors: string[] = [];
    try {
      const { structured } = await runDeSlopSynthesis(
        brief.brief,
        [],
        ['Instagram Story (9:16)', 'Instagram Square (1:1)'],
        { today: new Date(`${brief.today}T12:00:00Z`) },
      );

      if (brief.expectedDateIso) {
        const expected = formatDateLine(brief.expectedDateIso);
        if (structured.onImageText.dateLine !== expected) {
          errors.push(`dateLine "${structured.onImageText.dateLine}" != "${expected}"`);
        }
      }

      if (structured.palette.length < 3 || structured.palette.length > 4) {
        errors.push(`palette length ${structured.palette.length}`);
      } else {
        const cr = contrastRatio(structured.palette[0], structured.palette[1]);
        if (cr < 4.5) errors.push(`contrast ${cr.toFixed(2)} < 4.5`);
        if (isCreamAndOlivePalette(structured.palette)) errors.push('cream+olive palette');
        if (structured.palette.some(isNeonColor)) errors.push('neon hex');
      }

      const compiled = compilePrompt({
        fields: structured.image,
        energy: structured.energy,
        palette: structured.palette,
        onImageText: structured.onImageText,
        format: '9:16',
        kind: 'resolution',
      });
      if (compiled.prompt.length > MAX_COMPILED_PROMPT_LENGTH) {
        errors.push(`prompt length ${compiled.prompt.length}`);
      }
      const banned = findBannedTermViolation(compiled.prompt);
      if (banned) errors.push(`banned term "${banned}"`);
      if (/\bno\s+[a-z]/i.test(compiled.prompt)) errors.push('negation clause in positive prompt');
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }

    results.push({
      id: brief.id,
      label: brief.label,
      status: errors.length === 0 ? 'PASS' : 'FAIL',
      reason: errors.length === 0 ? 'ok' : errors.join('; '),
    });
  }

  console.log('\nInvvite Live Golden-Set Eval');
  console.log('------------------------------------------------------------------------');
  for (const r of results) {
    console.log(`[${r.status}] ${r.id}  ${r.label}  (${r.reason})`);
  }
  console.log('------------------------------------------------------------------------');

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`Passed: ${results.length - failed.length}/${results.length}`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

void main();
