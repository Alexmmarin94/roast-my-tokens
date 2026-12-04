import { z } from 'zod';

export const taskKind = z.enum(['short_translation', 'copy_edit', 'label_change', 'format_conversion', 'short_summary', 'field_extraction', 'debugging', 'write_tests', 'code_review']);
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
  const clean = text.trim().replace(/^(?:hey|hi|hola|vale|oye)[,!]\s*/i, '').replace(/^[¿¡]/, '')
    .replace(/^(?:(?:could|can|would) you (?:please )?|please |(?:me )?(?:podrías|puedes)(?: por favor)?[, ]+|por favor[, ]+)/i, '').replace(/[?？]$/, '').trim();
  if (clean.length > 4000 || unsafeContext.test(clean) || /\b(?:médic\w*|paciente|diagnóstico|contrato|contraseña|credenciales|urgente|producción|también|luego|jurídic\w*)\b/i.test(clean)
    || /https?:\/\/|<local_file>|<environment_context>|^\/\w/i.test(clean)) return null;
  // Match a request in the instruction, not words quoted from a log or code block.
  const instructionLine = clean.split(/[:\n]/, 1)[0].slice(0, 360);
  const workflows: TaskKind[] = [];
  if (/^(?:help (?:me )?|ay[úu]dame a )?(?:debug|diagnose|fix|investigate|troubleshoot|investiga(?:r)?|arregla(?:r)?|depura(?:r)?|soluciona(?:r)?|averigua .{0,30}por qu[ée]|why (?:does|is)|por qu[ée])\b/i.test(instructionLine)
    && /\b(?:error|bug|crash(?:es)?|fail(?:s|ure|ing|ed)?|exception|timeout|broken|falla|fallo|bloquea|cierra|incorrect[oa]|no funciona)\b/i.test(clean)) workflows.push('debugging');
  if (/^(?:write|add|create|generate|añade|añadir|escribe|escribir|crea|crear|genera)\s+(?:.{0,32} )?(?:tests?|pruebas)(?:\s|$)/i.test(instructionLine)) workflows.push('write_tests');
  if (/^(?:review|revisa(?:r)?|haz (?:una |un )?revisi[oó]n de)\s+(?:.{0,22} )?(?:pull request|diff|patch|code changes|cambios de c[oó]digo|parche|PR)\b/i.test(instructionLine)) workflows.push('code_review');
  if (workflows.length === 1) return workflows[0];
  if (clean.length > 800 || workflows.length > 1) return null;
  if (labelChange.test(clean) || /^(?:cambia|cambiar|renombra) (?:el (?:título|texto del botón)|la etiqueta) de ["“«][^"”»\n]{1,120}["”»] a ["“«][^"”»\n]{1,120}["”»][.!]?$/i.test(clean)) return 'label_change';
  if (literalTranslation.test(clean) || /^(?:traduce|traducir|tradúceme|translate) ["“«][^"”»\n]{1,120}["”»] (?:al?|to|into) [\p{L} -]{2,28}[.!]?$/iu.test(clean)) return 'short_translation';
  const split = /[:\n]/.exec(clean);
  if (!split) return null;
  const instruction = clean.slice(0, split.index).trim();
  const suppliedInput = clean.slice(split.index + 1).trim();
  if (suppliedInput.length < 3 || !/[\p{L}\d]/u.test(suppliedInput)) return null;
  if ((inlineTranslation.test(instruction) || /^(?:traduce|traducir|tradúceme)(?: (?:esto|esta frase|este texto|lo siguiente))? (?:al?|en) [\p{L} -]{2,25}$/iu.test(instruction)) && suppliedInput.length <= 240) return 'short_translation';
  if ((copyEdit.test(instruction) || /^(?:corrige|corregir|revisa) (?:solo )?(?:la (?:ortografía|puntuación|gramática)|las erratas)(?: de (?:esta frase|este texto))?$/i.test(instruction)) && suppliedInput.length <= 400) return 'copy_edit';
  if ((formatConversion.test(instruction) || /^(?:convierte|convertir|pasa) (?:este |esta )?(?:csv|json|lista|tabla) a (?:csv|json|markdown|una tabla)$/i.test(instruction)) && /[,;|\n{}\[\]]/.test(suppliedInput)) return 'format_conversion';
  if ((shortSummary.test(instruction) || /^(?:resume|resumir) (?:esto|este texto|esta nota|el siguiente texto) en (?:una frase|[1-3] (?:puntos|viñetas))$/i.test(instruction)) && suppliedInput.length >= 35) return 'short_summary';
  if ((fieldExtraction.test(instruction) || /^(?:extrae|extraer|saca) (?:solo )?(?:las fechas|los títulos|las etiquetas) de (?:este texto|esta lista|esta nota)$/i.test(instruction)) && suppliedInput.length >= 12) return 'field_extraction';
  return null;
}
