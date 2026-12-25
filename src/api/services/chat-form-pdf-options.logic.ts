import type { Prisma } from '@prisma/client';

type Field = { id: string; type: string };
export type ChatFormPdfOptions = {
  fieldIds: string[];
  filters: { section?: string; answers: Record<string, string | boolean> };
};

export function parseChatFormSections(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null;
  const sections = value.map((item) => (typeof item === 'string' ? item.trim() : ''));
  if (sections.some((item) => !item || item.length > 120) || new Set(sections).size !== sections.length) return null;
  return sections;
}

export function parseChatFormPdfOptions(
  fieldsValue: unknown,
  sectionsValue: unknown,
  value: unknown,
): ChatFormPdfOptions | null {
  const fields = fieldsValue as Field[];
  const sections = Array.isArray(sectionsValue) ? (sectionsValue as string[]) : [];
  if (!Array.isArray(fields)) return null;
  if (value == null) return { fieldIds: fields.map((field) => field.id), filters: { answers: {} } };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const fieldIds = input.fieldIds === undefined ? fields.map((field) => field.id) : input.fieldIds;
  if (
    !Array.isArray(fieldIds) ||
    !fieldIds.length ||
    fieldIds.length > fields.length ||
    fieldIds.some((id) => typeof id !== 'string' || !fields.some((field) => field.id === id)) ||
    new Set(fieldIds).size !== fieldIds.length
  )
    return null;
  const filters = input.filters === undefined ? {} : input.filters;
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return null;
  const filter = filters as Record<string, unknown>;
  if (filter.section !== undefined && (typeof filter.section !== 'string' || !sections.includes(filter.section)))
    return null;
  const answers = filter.answers === undefined ? {} : filter.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const answerValues = answers as Record<string, unknown>;
  if (Object.keys(answerValues).length > fields.length) return null;
  for (const [id, answer] of Object.entries(answerValues)) {
    const field = fields.find((item) => item.id === id);
    if (
      !field ||
      (field.type === 'checkbox'
        ? typeof answer !== 'boolean'
        : typeof answer !== 'string' || !answer.trim() || answer.length > 120)
    )
      return null;
  }
  return {
    fieldIds: fieldIds as string[],
    filters: {
      ...(filter.section ? { section: filter.section as string } : {}),
      answers: answerValues as Record<string, string | boolean>,
    },
  };
}

export function chatFormSubmissionWhere(options: ChatFormPdfOptions): Prisma.ChatFormSubmissionWhereInput {
  return {
    ...(options.filters.section ? { section: options.filters.section } : {}),
    AND: Object.entries(options.filters.answers).map(([id, value]) => ({ answers: { path: [id], equals: value } })),
  };
}
