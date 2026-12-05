const fields = ['model', 'effort', 'tokens', 'words', 'subject', 'language', 'from', 'to', 'agents', 'share', 'records'] as const;
export type HeadlineFacts = Partial<Record<typeof fields[number], string>>;
const supported = new Set<string>(fields);
const placeholder = /\{([a-z_]+)\}/g;

export function validHeadline(line: string) {
  return !/[{}]/.test(line.replace(placeholder, (match, key: string) => supported.has(key) ? '' : match));
}

export function renderHeadline(lines: string[] | undefined, fallback: string, facts: HeadlineFacts) {
  for (const line of lines ?? []) {
    let complete = true;
    const text = line.replace(placeholder, (_match, key: keyof HeadlineFacts) => {
      const value = facts[key];
      if (value === undefined) complete = false;
      return value ?? '';
    });
    if (complete) return text;
  }
  return fallback;
}
