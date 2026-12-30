import { expenseTitle, normalizeExpenseTitle } from "../utils/expenseText";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Expense, Prisma, PrismaClient } from "../../generated/prisma";
import {
  buildExportFile, CSV_CONTENT_TYPE, exportFilename, instantRangeForExport,
  toCsv, toXlsx, XLSX_CONTENT_TYPE, type ExportWindow,
} from "../services/expenseExport";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "../types/expense";
import { computeBudgetPace } from "../utils/budgetPace";
import {
  addCalendarDays, calendarDateInTimeZone, canonicalTimeZone, createdAtForParsedDate,
  DEFAULT_TIMEZONE, formatIsoDate, monthCalendar, today,
} from "../utils/dates";
import { UNSPECIFIED_METHOD_LABEL } from "../utils/paymentMethods";
import type { Principal, Scope } from "./config";

const none = z.strictObject({});
const isoDate = z.iso.date().refine((value) => !value.startsWith("0000-"), "Use a positive calendar year.");
const timezone = z.string().trim().max(100).transform((input, ctx) => {
  const canonical = canonicalTimeZone(input);
  if (canonical) return canonical;
  ctx.addIssue({ code: "custom", message: "Use an IANA timezone." });
  return z.NEVER;
});
const period = z.union([
  z.enum(["today", "week", "month"]),
  z.strictObject({ from: isoDate, to: isoDate }).refine(({ from, to }) => from <= to, "Use an ordered date range."),
]);
const fields = z.strictObject({
  amount: z.number().positive().multipleOf(0.01).max(1_000_000_000),
  category: z.enum(EXPENSE_CATEGORIES),
  title: z.string().transform(normalizeExpenseTitle).pipe(z.string().min(1)).optional(),
  description: z.string().trim().min(1),
  paymentMethod: z.enum(PAYMENT_METHODS),
  date: isoDate,
});
const snapshot = z.strictObject({
  amount: z.number(),
  category: z.string(),
  title: z.string(),
  description: z.string(),
  paymentMethod: z.enum(PAYMENT_METHODS).nullable(),
  createdAt: z.iso.datetime({ precision: 3 }),
});
const savedExpense = snapshot.extend({
  id: z.string(),
  date: isoDate,
  paymentMethod: z.enum([...PAYMENT_METHODS, UNSPECIFIED_METHOD_LABEL]),
  snapshot,
});
const filters = {
  category: fields.shape.category.optional(),
  paymentMethod: savedExpense.shape.paymentMethod.optional(),
  keyword: z.string().trim().min(1).max(200).optional(),
};
const dateRange = z.strictObject({ from: isoDate, to: isoDate });
const budgetAmount = z.number().int().positive().max(2_147_483_647);
const paceSchema = z.object({
  spent: z.number(), remaining: z.number(), usagePct: z.number(),
  daysInMonth: z.number(), dayOfMonth: z.number(), expectedPct: z.number(),
  statusKind: z.enum(["over", "too_fast", "slightly_ahead", "on_track", "under"]),
  statusText: z.string(),
});
const budget = z.object({ monthlyBudget: budgetAmount, pace: paceSchema }).nullable();
const cursorSchema = z.strictObject({ createdAt: snapshot.shape.createdAt, id: z.string().min(1) });
const maxExportRows = 5000;
const maxExportBytes = 2 * 1024 * 1024;
const maxExportDays = 366;

class ToolError extends Error {}

function readCursor(value: string) {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch {
    throw new ToolError("Invalid cursor.");
  }
}

function spreadsheetText(value: string) {
  return /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
}

function present({ id, createdAt, amount, category, title, description, paymentMethod }: Expense, zone: string): z.infer<typeof savedExpense> {
  const review = { createdAt: createdAt.toISOString(), amount, category, title, description, paymentMethod };
  return {
    ...review, id, date: today(zone, createdAt),
    paymentMethod: paymentMethod ?? UNSPECIFIED_METHOD_LABEL, snapshot: review,
  };
}

function resolvedPeriod(value: z.infer<typeof period>, zone: string, now: Date) {
  const window: ExportWindow = typeof value === "string" ? { kind: value } : { kind: "custom", ...value };
  const range = instantRangeForExport(window, zone, now);
  if (!range) throw new ToolError("Invalid date range.");
  const first = calendarDateInTimeZone(range.startInclusive, zone);
  const last = calendarDateInTimeZone(new Date(range.endExclusive.getTime() - 1), zone);
  return {
    window, first, range: { from: formatIsoDate(first), to: formatIsoDate(last) },
    time: { gte: range.startInclusive, lt: range.endExclusive },
  };
}

export function createFinanceServer(db: PrismaClient, { userId, scopes }: Principal, now: Date) {
  const server = new McpServer({ name: "finance-mcp", version: "0.1.0" });
  const orderBy = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.ExpenseOrderByWithRelationInput[];
  const owner = { userId };

  async function getSettings() {
    const row = await db.userSettings.findUnique({ where: owner });
    return { zone: canonicalTimeZone(row?.timezone ?? "") ?? DEFAULT_TIMEZONE, expected: row?.timezone ?? null };
  }

  function register<Input extends z.ZodRawShape, Output extends z.ZodRawShape>(
    name: string, scope: Scope, description: string, inputSchema: z.ZodObject<Input>,
    outputSchema: Output,
    run: (input: z.output<z.ZodObject<Input>>, zone: string, expectedTimezone: string | null) => Promise<z.output<z.ZodObject<Output>>>,
  ) {
    if (!scopes.has(scope)) return;
    const schema = z.object({ currency: z.literal("INR"), timezone: z.string(), ...outputSchema });
    server.registerTool<typeof schema, typeof inputSchema>(name, {
      description, inputSchema,
      outputSchema: schema,
      annotations: {
        readOnlyHint: scope === "read" || scope === "export",
        destructiveHint: name === "finance_delete_expense" || name === "finance_update_expense" || scope === "settings:write",
        idempotentHint: name === "finance_create_expense",
        openWorldHint: false,
      },
    }, async (args) => {
      try {
        const { zone, expected } = await getSettings();
        const data = await run(args, zone, expected);
        const structuredContent = { currency: "INR", timezone: zone, ...data };
        return { structuredContent, content: [{ type: "text", text: JSON.stringify(structuredContent) }] };
      } catch (error) {
        const message = error instanceof ToolError ? error.message : "Finance data is temporarily unavailable.";
        return { isError: true, content: [{ type: "text", text: message }] };
      }
    });
  }

  function expenseWhere(input: {
    category?: string; paymentMethod?: z.infer<typeof savedExpense.shape.paymentMethod>; keyword?: string;
  }, resolved?: ReturnType<typeof resolvedPeriod>): Prisma.ExpenseWhereInput {
    const method = input.paymentMethod === UNSPECIFIED_METHOD_LABEL ? null : input.paymentMethod;
    const keyword = input.keyword?.replace(/[\\%_]/g, "\\$&");
    return {
      ...owner, category: input.category, paymentMethod: method, createdAt: resolved?.time,
      OR: keyword ? [
        { title: { contains: keyword, mode: "insensitive" } },
        { description: { contains: keyword, mode: "insensitive" } },
      ] : undefined,
    };
  }

  function checkedDate(date: string, zone: string) {
    if (date > today(zone, now)) throw new ToolError("Expense date must be today or earlier.");
    return createdAtForParsedDate(date, zone, now);
  }

  async function budgetSnapshot(zone: string, additional = 0) {
    const row = await db.userBudget.findUnique({ where: owner });
    if (!row) return null;
    const { time } = resolvedPeriod("month", zone, now);
    const aggregate = await db.expense.aggregate({ where: { ...owner, createdAt: time }, _sum: { amount: true } });
    const pace = computeBudgetPace({
      monthlyBudget: row.monthlyBudget, spent: (aggregate._sum.amount ?? 0) + additional, ...monthCalendar(zone, now),
    });
    return { monthlyBudget: row.monthlyBudget, pace };
  }

  register("finance_list_expenses", "read", "List recent expenses and review snapshots.",
    z.strictObject({ ...filters, period: period.optional(), limit: z.number().int().min(1).max(50).default(10), cursor: z.string().max(512).optional() }),
    { expenses: z.array(savedExpense), nextCursor: z.string().nullable(), range: dateRange.optional() },
    async (input, zone) => {
      const resolved = input.period && resolvedPeriod(input.period, zone, now);
      const where = expenseWhere(input, resolved);
      if (input.cursor) {
        const cursor = readCursor(input.cursor);
        const createdAt = new Date(cursor.createdAt);
        where.OR = [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: cursor.id } }];
      }
      const rows = await db.expense.findMany({ where, orderBy, take: input.limit + 1 });
      const expenses = rows.slice(0, input.limit).map((row) => present(row, zone));
      const last = expenses[expenses.length - 1];
      const nextCursor = rows.length > input.limit && last
        ? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id })).toString("base64url") : null;
      return { expenses, nextCursor, ...(resolved && { range: resolved.range }) };
    });

  register("finance_spending_summary", "read", "Summarize matching expenses over a local calendar period.",
    z.strictObject({ ...filters, period: period.default("month") }),
    {
      range: dateRange, total: z.number(), count: z.number(),
      byCategory: z.record(z.string(), z.number()), byPaymentMethod: z.record(z.string(), z.number()),
      largest: savedExpense.nullable(), dailyAverage: z.number().optional(),
    }, async (input, zone) => {
      const resolved = resolvedPeriod(input.period, zone, now);
      const where = expenseWhere(input, resolved);
      const summary = await db.$transaction(async (tx) => {
        const aggregate = await tx.expense.aggregate({ where, _sum: { amount: true }, _count: true });
        const categories = await tx.expense.groupBy({ by: ["category"], where, _sum: { amount: true } });
        const methods = await tx.expense.groupBy({ by: ["paymentMethod"], where, _sum: { amount: true } });
        const largest = await tx.expense.findFirst({ where, orderBy: [{ amount: "desc" }, ...orderBy] });
        return { aggregate, categories, methods, largest };
      }, { isolationLevel: "RepeatableRead" });
      const total = summary.aggregate._sum.amount ?? 0;
      return {
        range: resolved.range, total, count: summary.aggregate._count,
        byCategory: Object.fromEntries(summary.categories.map((row) => [row.category, row._sum.amount ?? 0])),
        byPaymentMethod: Object.fromEntries(summary.methods.map((row) => [row.paymentMethod ?? UNSPECIFIED_METHOD_LABEL, row._sum.amount ?? 0])),
        largest: summary.largest && present(summary.largest, zone),
        ...(input.period === "month" && { dailyAverage: total / monthCalendar(zone, now).dayOfMonth }),
      };
    });

  register("finance_get_budget", "read", "Get current monthly budget and pace.", none, { budget },
    async (_input, zone) => ({ budget: await budgetSnapshot(zone) }));
  register("finance_get_settings", "read", "Get effective settings and a review value for settings edits.",
    none, { expectedTimezone: z.string().nullable() },
    async (_input, _zone, expectedTimezone) => ({ expectedTimezone }));

  register("finance_preview_expense", "read", "Preview expense fields and projected budget without saving.",
    fields.partial(), { proposal: fields.partial(), missing: z.array(z.string()), projectedBudget: budget },
    async (proposal, zone) => {
      if (proposal.date) checkedDate(proposal.date, zone);
      const missing = Object.keys(fields.shape).filter((key) => key !== "title" && !(key in proposal));
      const thisMonth = proposal.date?.slice(0, 7) === today(zone, now).slice(0, 7);
      return { proposal, missing, projectedBudget: thisMonth && proposal.amount ? await budgetSnapshot(zone, proposal.amount) : null };
    });

  register("finance_create_expense", "write", "Save a confirmed expense. Reuse the UUID only when retrying that operation.",
    fields.extend({ id: z.uuid() }), { expense: savedExpense, created: z.boolean() },
    async ({ id, date, title, ...fields }, zone) => {
      const values = { ...fields, title: expenseTitle(title, fields.description) };
      const data = { ...owner, ...values, id: id.toLowerCase(), createdAt: checkedDate(date, zone) };
      const result = await db.expense.createMany({ data, skipDuplicates: true });
      if (result.count === 1) return { expense: present(data, zone), created: true };
      const existing = await db.expense.findFirst({ where: { ...owner, id: data.id, ...values } });
      if (!existing || today(zone, existing.createdAt) !== date) throw new ToolError("Expense ID conflict.");
      return { expense: present(existing, zone), created: false };
    });

  async function rejectMutation(id: string): Promise<never> {
    const row = await db.expense.findFirst({ where: { ...owner, id }, select: { id: true } });
    throw new ToolError(row ? "Stale expense snapshot." : "Expense unavailable.");
  }
  const reviewed = z.strictObject({ id: z.string().min(1).max(200), expected: snapshot });
  register("finance_update_expense", "write", "Update an expense using its current review snapshot.",
    reviewed.extend({ patch: fields.partial().refine((value) => Object.keys(value).length > 0, "Provide a patch.") }),
    { expense: savedExpense }, async ({ id, expected, patch: { date, ...patch } }, zone) => {
      const fields = { ...patch, ...(date && { createdAt: checkedDate(date, zone) }) };
      const [updated] = await db.expense.updateManyAndReturn({
        where: { ...owner, id, ...expected, createdAt: new Date(expected.createdAt) }, data: fields,
      });
      if (!updated) return rejectMutation(id);
      return { expense: present(updated, zone) };
    });
  register("finance_delete_expense", "delete", "Delete an expense using its current review snapshot.",
    reviewed, { id: z.string(), deleted: z.literal(true) }, async ({ id, expected }) => {
      const result = await db.expense.deleteMany({ where: { ...owner, id, ...expected, createdAt: new Date(expected.createdAt) } });
      if (!result.count) return rejectMutation(id);
      return { id, deleted: true as const };
    });

  register("finance_set_budget", "settings:write", "Set a whole-rupee monthly limit. Pass null as expected for an unset budget.",
    z.strictObject({ monthlyBudget: budgetAmount, expected: budgetAmount.nullable().optional() }), { monthlyBudget: budgetAmount },
    async ({ monthlyBudget, expected }) => {
      const data = { ...owner, monthlyBudget };
      if (expected === undefined) await db.userBudget.upsert({ where: owner, create: data, update: { monthlyBudget } });
      else {
        const result = expected === null
          ? await db.userBudget.createMany({ data, skipDuplicates: true })
          : await db.userBudget.updateMany({ where: { ...owner, monthlyBudget: expected }, data: { monthlyBudget } });
        if (!result.count) throw new ToolError("Stale budget setting.");
      }
      return { monthlyBudget };
    });
  register("finance_set_timezone", "settings:write", "Set an IANA timezone. Pass the expectedTimezone from settings when reviewed.",
    z.strictObject({ timezone, expected: z.string().max(100).nullable().optional() }), { effectiveTimezone: z.string() },
    async ({ timezone, expected }) => {
      const data = { ...owner, timezone };
      if (expected === undefined) await db.userSettings.upsert({ where: owner, create: data, update: { timezone } });
      else {
        const result = expected === null
          ? await db.userSettings.createMany({ data, skipDuplicates: true })
          : await db.userSettings.updateMany({ where: { ...owner, timezone: expected }, data: { timezone } });
        if (!result.count) throw new ToolError("Stale timezone setting.");
      }
      return { effectiveTimezone: timezone };
    });

  register("finance_export_expenses", "export", "Export up to 366 days, 5,000 rows and 2 MiB as CSV or XLSX.",
    z.strictObject({ period: period.default("month"), format: z.enum(["csv", "xlsx"]).default("csv") }),
    { range: dateRange, filename: z.string(), mimeType: z.string(), rowCount: z.number(), encoding: z.literal("base64"), data: z.string() },
    async (input, zone) => {
      const resolved = resolvedPeriod(input.period, zone, now);
      const tooLarge = () => new ToolError("Export too large. Choose a smaller date range.");
      if (resolved.range.to > formatIsoDate(addCalendarDays(resolved.first, maxExportDays - 1))) throw tooLarge();
      const rows = await db.expense.findMany({
        where: { ...owner, createdAt: resolved.time }, orderBy, take: maxExportRows + 1,
      });
      if (rows.length > maxExportRows) throw tooLarge();
      const expenses = input.format === "csv" ? rows.map((row) => ({
        ...row,
        category: spreadsheetText(row.category),
        description: spreadsheetText(row.description),
        title: spreadsheetText(row.title ?? ""),
      })) : rows;
      const file = await buildExportFile(expenses, resolved.window, zone, input.format, now);
      const empty = file.empty;
      const buffer = !file.empty ? file.buffer : input.format === "csv" ? Buffer.from(toCsv([])) : await toXlsx([]);
      if (buffer.length > maxExportBytes) throw tooLarge();
      return {
        range: resolved.range,
        filename: empty ? exportFilename(resolved.window, input.format, zone, now) : file.filename,
        mimeType: empty ? (input.format === "csv" ? CSV_CONTENT_TYPE : XLSX_CONTENT_TYPE) : file.contentType,
        rowCount: rows.length, encoding: "base64" as const, data: buffer.toString("base64"),
      };
    });
  return server;
}
