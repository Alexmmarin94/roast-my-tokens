import { z } from 'zod';

export const taskKind = z.enum(['short_translation', 'copy_edit', 'label_change', 'format_conversion', 'short_summary', 'field_extraction']);
export type TaskKind = z.infer<typeof taskKind>;
export const taskEvidence = z.object({
  thread: z.string().min(1).max(120), turn: z.string().min(1).max(120), kind: taskKind,
});
export type TaskEvidence = z.infer<typeof taskEvidence>;

const literal = '["“][^"”\\n]{1,120}["”]';
const labelChange = new RegExp(`^(?:change|replace|rename) the (?:button label|heading|page title|menu label|link text) from ${literal} to ${literal}[.!]?$`, 'i');
const literalTranslation = new RegExp(`^translate ${literal} (?:into|to) [a-z][a-z -]{1,25}[.!]?$`, 'i');
const formatConversion = /^(?:convert|format) (?:this|the following) (?:csv|json|list|table) (?:into|as|to) (?:csv|json|markdown|a markdown table)$/i;
const copyEdit = /^(?:(?:fix|correct) (?:only )?(?:the )?(?:typos|spelling|punctuation|grammar)(?: and (?:typos|spelling|punctuation|grammar))?(?: in (?:this|the following)(?: sentence| text| paragraph)?)?|proofread (?:this|the following)(?: sentence| text| paragraph)?)$/i;
const inlineTranslation = /^translate (?:this(?: (?:short )?(?:sentence|text|phrase))? )?(?:into|to) [a-z][a-z -]{1,25}$/i;
const shortSummary = /^summari[sz]e (?:this|the following) (?:note|paragraph|text|update) in (?:one sentence|[1-3] (?:bullet points|bullets))$/i;
const fieldExtraction = /^extract (?:only )?(?:the )?(?:titles|headings|dates|tags|order ids|item names) from (?:this|the following) (?:short )?(?:note|text|list|snippet)$/i;
const unsafeContext = /\b(?:medical|clinical|patient|prescription|diagnos\w*|dosage|legal|lawsuit|contractual|tax|investment|securit\w*|credential\w*|password\w*|api keys?|production|urgent|accessibility|embedded commands?|execute|run commands?|validate against|also|and then|do not change the meaning)\b/i;

export function detectTask(text: string): TaskKind | null {
  const clean = text.trim().replace(/^please\s+/i, '');
  if (clean.length > 800 || unsafeContext.test(clean) || /https?:\/\/|<local_file>|<environment_context>|^\/\w/i.test(clean)) return null;
  if (labelChange.test(clean)) return 'label_change';
  if (literalTranslation.test(clean)) return 'short_translation';
  const colon = clean.indexOf(':');
  if (colon < 0) return null;
  const instruction = clean.slice(0, colon).trim();
  const suppliedInput = clean.slice(colon + 1).trim();
  if (suppliedInput.length < 3 || !/[\p{L}\d]/u.test(suppliedInput)) return null;
  if (inlineTranslation.test(instruction) && suppliedInput.length <= 240) return 'short_translation';
  if (copyEdit.test(instruction) && suppliedInput.length <= 400) return 'copy_edit';
  if (formatConversion.test(instruction) && /[,;|\n{}\[\]]/.test(suppliedInput)) return 'format_conversion';
  if (shortSummary.test(instruction) && suppliedInput.length >= 35) return 'short_summary';
  if (fieldExtraction.test(instruction) && suppliedInput.length >= 12) return 'field_extraction';
  return null;
}
