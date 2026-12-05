// A local display preview is temporary. Keep it separate from usage events and exports.
export function displayTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || /^(?:<|#\s*AGENTS\.md|\{\s*")/i.test(text)) return null;
  return text;
}

export function savedTitle(value: unknown) {
  const title = displayTitle(value);
  return title && !/^(?:new (?:chat|thread|conversation)|untitled(?: conversation)?|(?:agent session|session|conversation)\s*(?:[·:#-]?\s*(?:[a-f0-9-]{6,}|(?:on )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d+.*|\d{4}-\d{2}-\d{2}.*))?)$/i.test(title) ? title : null;
}

export function previewTitle(value: string) {
  const text = displayTitle(value);
  return text && text.length > 360 ? text.slice(0, 359) + '…' : text;
}

export function userRequest(text: string) {
  const marker = /(?:^|\n)#{1,3}\s*My request(?: for Codex)?:[ \t]*\n?/i.exec(text);
  let body = marker ? text.slice(marker.index + marker[0].length).trim() : text.trim();
  // Extensions sometimes prepend environment or editor metadata to the same user message.
  body = body.replace(/^(?:<(environment_context|ide_opened_file|ide_selection|user_instructions)>[\s\S]*?<\/\1>\s*)+/i, '').trim();
  return /^<(?:environment_context|permissions instructions|user_instructions|INSTRUCTIONS|skill|turn_aborted|subagent_notification)\b|^#\s*AGENTS\.md/im.test(body) ? '' : body;
}

export type ThreadContext = { parent?: string; project?: string; agent?: string; isAgent?: boolean };
export type ThreadContexts = Record<string, ThreadContext>;
export type TurnActivity = { thread: string; turn: string; at: number };

export function projectName(path: unknown) {
  return typeof path === 'string' ? displayTitle(path.split(/[\\/]/).filter(Boolean).at(-1)) ?? undefined : undefined;
}

// Resolve only links Codex recorded. Conflicting parents or loops cannot establish ownership.
export function conversationRoots(events: { thread: string; parent: string | null }[], contexts: ThreadContexts) {
  const links = new Map<string, string | null>();
  function link(id: string, parent?: string | null) {
    if (!parent || id === parent || contexts[id]?.isAgent === false) return;
    if (!links.has(id)) links.set(id, parent);
    else if (links.get(id) !== parent) links.set(id, null);
  }
  for (const [id, info] of Object.entries(contexts)) link(id, info.parent);
  for (const event of events) link(event.thread, event.parent);
  const roots = new Map<string, string>();
  for (const id of links.keys()) {
    if (roots.has(id)) continue;
    const visited = new Set<string>();
    let cursor = id;
    while (links.get(cursor) && !roots.has(cursor) && !visited.has(cursor)) {
      visited.add(cursor);
      cursor = links.get(cursor)!;
    }
    const root = roots.get(cursor) ?? cursor;
    for (const member of visited) roots.set(member, visited.has(cursor) ? member : root);
  }
  return roots;
}
