export const EXPENSE_TITLE_MAX_LENGTH = 60;

export function normalizeExpenseTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  const singleLine = value.trim().replace(/\s+/gu, " ");
  return Array.from(singleLine).slice(0, EXPENSE_TITLE_MAX_LENGTH).join("").trimEnd();
}

export function expenseTitle(value: unknown, description: string): string {
  return normalizeExpenseTitle(value) || normalizeExpenseTitle(description) || "Expense";
}

export function previewExpenseDescription(description: string): string {
  const previewLength = 3000;
  if (description.length <= previewLength) return description;
  return description.slice(0, previewLength).replace(/[\uD800-\uDBFF]$/u, "").trimEnd() + "\u2026";
}
