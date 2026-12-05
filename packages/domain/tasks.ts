import { z } from 'zod';

export const taskKind = z.enum(['short_translation', 'copy_edit', 'label_change', 'format_conversion', 'short_summary', 'field_extraction', 'debugging', 'write_tests', 'code_review', 'intent_review', 'batch_work', 'batch_continuation']);
export type TaskKind = z.infer<typeof taskKind>;
const languages = ['English', 'French', 'Spanish', 'German', 'Italian', 'Portuguese', 'Japanese', 'Chinese', 'Korean', 'Arabic'] as const;
const formats = ['CSV', 'JSON', 'Markdown', 'list', 'table'] as const;
// These labels come from the instruction itself. Keep free-form request text out of task evidence.
const subjects = [
  ['debugging', 'timeout', /\b(?:timeouts?|timed out|tiempo de espera)\b/i],
  ['debugging', 'crash', /\b(?:crash(?:es|ed)?|cierra)\b/i],
  ['debugging', 'exception', /\b(?:exceptions?|excepci[oó]n)\b/i],
  ['write_tests', 'unit tests', /\b(?:unit tests?|pruebas unitarias)\b/i],
  ['write_tests', 'integration tests', /\b(?:integration tests?|pruebas de integraci[oó]n)\b/i],
  ['write_tests', 'end-to-end tests', /\b(?:end[- ]to[- ]end tests?|e2e tests?|pruebas e2e)\b/i],
  ['code_review', 'pull request', /\b(?:pull request|PR)\b/i],
  ['code_review', 'diff', /\bdiff\b/i],
  ['code_review', 'patch', /\b(?:patch|parche)\b/i],
  ['copy_edit', 'spelling', /\b(?:spelling|typos|ortograf[ií]a|erratas)\b/i],
  ['copy_edit', 'punctuation', /\b(?:punctuation|puntuaci[oó]n)\b/i],
  ['copy_edit', 'grammar', /\b(?:grammar|gram[aá]tica)\b/i],
  ['short_summary', 'one sentence', /\b(?:one sentence|una frase)\b/i],
  ['field_extraction', 'headings', /\bheadings\b/i],
  ['field_extraction', 'titles', /\b(?:titles|t[ií]tulos)\b/i],
  ['field_extraction', 'dates', /\b(?:dates|fechas)\b/i],
  ['field_extraction', 'tags', /\b(?:tags|etiquetas)\b/i],
  ['field_extraction', 'order IDs', /\border ids\b/i],
  ['field_extraction', 'item names', /\bitem names\b/i],
] as const;
const details = z.object({
  kind: taskKind, words: z.number().int().positive().optional(), language: z.enum(languages).optional(),
  from: z.enum(formats).optional(), to: z.enum(formats).optional(),
  subject: z.enum(subjects.map(([, label]) => label)).optional(),
  priorTurn: z.string().min(1).max(120).optional(), priorKind: taskKind.optional(),
});
export type TaskDetails = z.infer<typeof details>;
export const taskEvidence = details.extend({ thread: z.string().min(1).max(120), turn: z.string().min(1).max(120) });
export type TaskEvidence = z.infer<typeof taskEvidence>;

function taskSubject(kind: TaskKind, instruction: string): TaskDetails {
  const matches = subjects.filter(([task, , pattern]) => task === kind && pattern.test(instruction));
  return matches.length === 1 ? { kind, subject: matches[0][1] } : { kind };
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'word' }) : null;
function wordCount(text: string) {
  if (!segmenter) return undefined;
  return [...segmenter.segment(text)].filter(part => part.isWordLike).length || undefined;
}

const spanishNames = ['inglés', 'francés', 'español', 'alemán', 'italiano', 'portugués', 'japonés', 'chino', 'coreano', 'árabe'];
function translation(instruction: string, source: string): TaskDetails {
  const name = /(?:\bto|\binto|\bal?|\ben)\s+([\p{L}-]+)[.!]?$/iu.exec(instruction)?.[1].toLowerCase();
  const language = languages.find((value, i) => value.toLowerCase() === name || spanishNames[i] === name);
  return { kind: 'short_translation', words: wordCount(source), language };
}
const formatNames: Record<string, typeof formats[number]> = {
  csv: 'CSV', json: 'JSON', markdown: 'Markdown', 'markdown table': 'Markdown', list: 'list', lista: 'list', table: 'table', tabla: 'table',
};
const literal = '["“«]([^"”»\\n]{1,120})["”»]';
const labelChange = new RegExp(`^(?:(?:change|replace|rename) the (?:button label|heading|page title|menu label|link text) from|(?:cambia|cambiar|renombra) (?:el (?:título|texto del botón)|la etiqueta) de) ${literal} (?:to|a) ${literal}[.!]?$`, 'iu');
const literalTranslation = new RegExp(`^(?:translate|traduce|traducir|tradúceme) ${literal} (?:into|to|al?|en) [\\p{L} -]{2,28}[.!]?$`, 'iu');
const formatConversion = /^(?:convert|format) (?:this|the following) (?:csv|json|list|table) (?:into|as|to) (?:csv|json|markdown|a markdown table)$/i;
const copyEdit = /^(?:(?:fix|correct) (?:only )?(?:the )?(?:typos|spelling|punctuation|grammar)(?: and (?:typos|spelling|punctuation|grammar))?(?: in (?:this|the following)(?: sentence| text| paragraph)?)?|proofread (?:this|the following)(?: sentence| text| paragraph)?)$/i;
const inlineTranslation = /^translate (?:this(?: (?:short )?(?:sentence|text|phrase))? )?(?:into|to) [a-z][a-z -]{1,25}$/i;
const shortSummary = /^summari[sz]e (?:this|the following) (?:note|paragraph|text|update) in (?:one sentence|[1-3] (?:bullet points|bullets))$/i;
const fieldExtraction = /^extract (?:only )?(?:the )?(?:titles|headings|dates|tags|order ids|item names) from (?:this|the following) (?:short )?(?:note|text|list|snippet)$/i;
const unsafeContext = /\b(?:medical|clinical|patient|prescription|diagnos\w*|dosage|legal|lawsuit|contractual|tax|investment|securit\w*|credential\w*|password\w*|api keys?|production|urgent|accessibility|embedded commands?|execute|run commands?|validate against|also|and then|do not change the meaning)\b/i;

export function describeTask(text: string): TaskDetails | null {
  const clean = text.trim().replace(/^(?:hey|hi|hola|vale|oye)[,!]\s*/i, '').replace(/^[¿¡]/, '')
    .replace(/^(?:(?:could|can|would) you (?:please )?|please |(?:me )?(?:podrías|puedes)(?: por favor)?[, ]+|por favor[, ]+)/i, '').replace(/[?？]$/, '').trim();
  if (clean.length > 4000 || unsafeContext.test(clean) || /\b(?:médic\w*|paciente|diagnóstico|contrato|contraseña|credenciales|urgente|producción|también|luego|jurídic\w*)\b/i.test(clean)
    || /https?:\/\/|<local_file>|<environment_context>|^\/\w/i.test(clean)) return null;
  // Match a request in the instruction, not words quoted from a log or code block.
  const instructionLine = clean.split(/[:\n]/, 1)[0].slice(0, 360);
  if (/^(?:(?:(?:do|run|review|check|give me) )?(?:(?:another|one more|the next|next) (?:batch|round|set)|one more|same again)|(?:(?:haz(?:me)?|dame|revisa|comprueba) )?(?:(?:otra|una|la siguiente|siguiente) (?:tanda|ronda)(?: m[áa]s)?|(?:otro|el siguiente) lote(?: m[áa]s)?|otr[oa] m[áa]s))(?:,? (?:please|por favor))?[.!]?$/iu.test(clean)) return { kind: 'batch_continuation', words: wordCount(clean) };
  const workflows: TaskKind[] = [];
  if (/^(?:review|audit|check|validate|classify|revisa(?:r)?|comprueba|valida(?:r)?|clasifica(?:r)?|audita)\b/i.test(instructionLine)
    && /\b(?:intents?|intent labels?|intenci[oó]n(?:es)?)\b/i.test(instructionLine)) workflows.push('intent_review');
  if (/^(?:help (?:me )?|ay[úu]dame a )?(?:debug|diagnose|fix|investigate|troubleshoot|investiga(?:r)?|arregla(?:r)?|depura(?:r)?|soluciona(?:r)?|averigua .{0,30}por qu[ée]|why (?:does|is)|por qu[ée])\b/i.test(instructionLine)
    && /\b(?:error|bug|crash(?:es)?|fail(?:s|ure|ing|ed)?|exception|timeout|broken|falla|fallo|bloquea|cierra|incorrect[oa]|no funciona)\b/i.test(clean)) workflows.push('debugging');
  if (/^(?:write|add|create|generate|añade|añadir|escribe|escribir|crea|crear|genera)\s+(?:.{0,32} )?(?:tests?|pruebas)(?:\s|$)/i.test(instructionLine)) workflows.push('write_tests');
  if (/^(?:review|revisa(?:r)?|haz (?:una |un )?revisi[oó]n de)\s+(?:.{0,22} )?(?:pull request|diff|patch|code changes|cambios de c[oó]digo|parche|PR)\b/i.test(instructionLine)) workflows.push('code_review');
  if (workflows.length === 1) return taskSubject(workflows[0], instructionLine);
  if (!workflows.length && /^(?:review|check|process|compare|classify|inspect|revisa|procesa|compara|clasifica|examina)\b/i.test(instructionLine)
    && /\b(?:batches|batch|sets? of \d+|lotes?|tandas?|grupos de \d+)\b/i.test(instructionLine)) return { kind: 'batch_work' };
  if (clean.length > 800 || workflows.length > 1) return null;
  const labels = labelChange.exec(clean);
  if (labels) return { kind: 'label_change', words: wordCount(labels[2]) };
  const quotedTranslation = literalTranslation.exec(clean);
  if (quotedTranslation) return translation(clean, quotedTranslation[1]);
  const split = /[:\n]/.exec(clean);
  if (!split) return null;
  const instruction = clean.slice(0, split.index).trim();
  const suppliedInput = clean.slice(split.index + 1).trim();
  if (suppliedInput.length < 3 || !/[\p{L}\d]/u.test(suppliedInput)) return null;
  if ((inlineTranslation.test(instruction) || /^(?:traduce|traducir|tradúceme)(?: (?:esto|esta frase|este texto|lo siguiente))? (?:al?|en) [\p{L} -]{2,25}$/iu.test(instruction)) && suppliedInput.length <= 240) return translation(instruction, suppliedInput);
  if ((copyEdit.test(instruction) || /^(?:corrige|corregir|revisa) (?:solo )?(?:la (?:ortografía|puntuación|gramática)|las erratas)(?: de (?:esta frase|este texto))?$/i.test(instruction)) && suppliedInput.length <= 400) return { ...taskSubject('copy_edit', instruction), words: wordCount(suppliedInput) };
  if ((formatConversion.test(instruction) || /^(?:convierte|convertir|pasa) (?:este |esta )?(?:csv|json|lista|tabla) a (?:csv|json|markdown|una tabla)$/i.test(instruction)) && /[,;|\n{}\[\]]/.test(suppliedInput)) {
    const [from, to] = instruction.toLowerCase().match(/\b(?:markdown table|markdown|csv|json|lista?|table|tabla)\b/g) ?? [];
    return { kind: 'format_conversion', from: formatNames[from ?? ''], to: formatNames[to ?? ''] };
  }
  if ((shortSummary.test(instruction) || /^(?:resume|resumir) (?:esto|este texto|esta nota|el siguiente texto) en (?:una frase|[1-3] (?:puntos|viñetas))$/i.test(instruction)) && suppliedInput.length >= 35) return { ...taskSubject('short_summary', instruction), words: wordCount(suppliedInput) };
  if ((fieldExtraction.test(instruction) || /^(?:extrae|extraer|saca) (?:solo )?(?:las fechas|los títulos|las etiquetas) de (?:este texto|esta lista|esta nota)$/i.test(instruction)) && suppliedInput.length >= 12) return { ...taskSubject('field_extraction', instruction), words: wordCount(suppliedInput) };
  return null;
}

export function detectTask(text: string): TaskKind | null {
  return describeTask(text)?.kind ?? null;
}
