// A local display preview is temporary. Keep it separate from usage events and exports.
export function displayTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || /^(?:<|#\s*AGENTS\.md|\{\s*")/i.test(text)) return null;
  const points = Array.from(text);
  return points.length > 96 ? points.slice(0, 95).join('') + '…' : text;
}

export function userRequest(text: string) {
  const marker = /(?:^|\n)#{1,3}\s*My request(?: for Codex)?:[ \t]*\n?/i.exec(text);
  const trimmed = marker ? text.slice(marker.index + marker[0].length).trim() : text.trim();
  return /^<(?:environment_context|permissions instructions|user_instructions|INSTRUCTIONS|skill|turn_aborted|subagent_notification)\b|^#\s*AGENTS\.md/im.test(trimmed) ? '' : trimmed;
}
