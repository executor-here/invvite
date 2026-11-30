import { getResolutionById } from './studio-logic';

export function formatPickerSummaryLabel(selectedResolutions: ReadonlyArray<string>): string {
  const specs = selectedResolutions
    .map((id) => getResolutionById(id))
    .filter((spec): spec is NonNullable<typeof spec> => Boolean(spec));

  if (specs.length === 0) {
    return 'Select formats';
  }

  if (specs.length === 1) {
    const only = specs[0];
    return `${only.platformName} · ${only.label} ${only.aspectRatio}`;
  }

  const platformNames = Array.from(new Set(specs.map((spec) => spec.platformName)));
  if (platformNames.length === 1) {
    return `${platformNames[0]} · ${specs.length} formats`;
  }

  return `${platformNames.length} platforms · ${specs.length} formats`;
}

export function getFirstName(displayName?: string | null, email?: string | null): string {
  const trimmed = (displayName || '').trim();
  if (trimmed) {
    return trimmed.split(/\s+/)[0];
  }
  const emailPrefix = (email || '').split('@')[0]?.trim();
  if (emailPrefix) {
    return emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1);
  }
  return 'Account';
}
