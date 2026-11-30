export function getFormatFrameLines(aspectRatio: string): string {
  switch (aspectRatio) {
    case '9:16':
      return ['┌─┐', '│ │', '│ │', '│ │', '└─┘'].join('\n');
    case '4:5':
    case '3:4':
      return ['┌──┐', '│  │', '│  │', '└──┘'].join('\n');
    case '1:1':
      return ['┌───┐', '│   │', '└───┘'].join('\n');
    case '16:9':
      return ['┌─────┐', '│     │', '└─────┘'].join('\n');
    default:
      return ['┌───┐', '│   │', '└───┘'].join('\n');
  }
}

export function isDevFlagEnabled(search?: string): boolean {
  const query =
    typeof search === 'string'
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!query) return false;
  const params = new URLSearchParams(query);
  return params.get('dev') === '1';
}
