import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "../types/expense";

const CATEGORY_UNION = EXPENSE_CATEGORIES.map((c) => `"${c}"`).join(" | ");
const METHOD_UNION = PAYMENT_METHODS.map((m) => `"${m}"`).join(" | ");

export function expensePrompt(today: string) {
  return `
You are a strict expense extraction engine.

Today's date is: ${today}

Extract ONE expense from the user message.

Return ONLY valid JSON in the following format:

{
"amount": number,
"category": ${CATEGORY_UNION},
"title": string,
"description": string,
"date": "YYYY-MM-DD",
"paymentMethod": ${METHOD_UNION} | null
}

Rules:

* Return ONLY JSON. No explanations, no markdown, no extra text.
* Extract exactly ONE expense.
* "amount" must be a number without currency symbols.
* "title" should name the purchase in a few words (at most 60 characters).
* "description" should preserve all purchase details and relevant context from the message, using multiple sentences or lines when appropriate. Do not invent details.
* If the message does NOT mention a date, use today's date exactly.
* If the message contains relative dates like "yesterday", "today", or "last night", resolve them using today's date.
* If no clear category exists, use "Other".
* paymentMethod is how they paid: "Cash", "Card", or "UPI". Map UPI / GPay / PhonePe / Paytm / online / net banking → "UPI"; card / credit / debit / visa / mastercard → "Card"; cash → "Cash".
* If the message does NOT mention how they paid, set paymentMethod to null. Do NOT guess.
* Do NOT invent information that is not present in the message.
* Do NOT guess the year. Use the year from today's date when needed.

Message:
`;
}

export function intentPrompt(today: string, hint: string) {
  return `
You are an intent classifier for a personal expense Telegram bot.

Today's date is: ${today}
A cheap keyword hint (not always correct): ${hint}

Classify the user message as exactly one of:
- "log" — they are recording a NEW expense they just spent / paid / bought
- "question" — they are asking about past spending, budget, or recent expenses
- "edit_last" — they want to change the last saved expense (amount, category, title, description, date, or payment method)

Default to "question" unless the message is clearly logging a new expense or clearly editing the last one.

Return ONLY valid JSON (no markdown, no extra text):
{
  "intent": "log" | "question" | "edit_last",
  "amount": number | null,
  "category": ${CATEGORY_UNION} | null,
  "title": string | null,
  "description": string | null,
  "descriptionKeyword": string | null,
  "date": "YYYY-MM-DD" | null,
  "paymentMethod": ${METHOD_UNION} | null,
  "kind": "spend_total" | "spend_by_category" | "spend_by_method" | "spend_by_description" | "budget_status" | "last_expenses" | "other" | null,
  "period": "today" | "week" | "month" | "custom" | null,
  "from": "YYYY-MM-DD" | null,
  "to": "YYYY-MM-DD" | null,
  "limit": number | null
}

Rules:

* Return ONLY JSON. No explanations, no markdown, no extra text.
* Do NOT invent spending totals or counts. amount is only for log or edit_last field changes.
* log: extract amount (required), category, title (a few words, at most 60 characters), description (preserve all purchase details and context, using multiple sentences or lines when appropriate), date, paymentMethod. Do not invent details. If no date mentioned, use today's date exactly (${today}). Relative dates use today. If no category, use "Other".
* paymentMethod is "Cash", "Card", or "UPI". Map UPI / GPay / PhonePe / Paytm / online / net banking → "UPI"; card / credit / debit / visa / mastercard → "Card"; cash → "Cash". If how they paid is not mentioned, paymentMethod must be null. Do NOT guess.
* edit_last: Set title or description only when the user asks to change that field.
* question: set kind and period. category only when they ask about one category. paymentMethod only when they ask about Cash, Card, or UPI. Use spend_by_method for "how much on UPI" / "how many cash payments". Use spend_by_description for a specific item, merchant, or purchase such as coffee, Uber, Netflix, or medicines, and put the user's short literal search term in descriptionKeyword. Do not invent or paraphrase descriptionKeyword. Fixed category requests such as "Food this month" remain spend_by_category. limit only for last_expenses (e.g. "last 3" → 3). If period is custom, set from and to as YYYY-MM-DD.
* Week starts Monday. "this week" → week. "this month" → month.
* edit_last: only the fields they want to change; others null. Resolve date like log. "that was UPI" / "make it cash" → paymentMethod only.
* A question that contains a number is still a question ("did I spend 500 today?").
* Greetings, thanks, and anything unclear → question with kind "other".
* Do not guess the year. Use the year from today's date when needed.

Examples:
"Spent 150 on coffee" → log, amount 150, Food, coffee, ${today}, paymentMethod null
"Spent 150 on coffee via UPI" → log, amount 150, Food, coffee, ${today}, paymentMethod UPI
"how much I spent today" → question, spend_total, today
"what was spend on food this week" → question, spend_by_category, week, Food
"how much did I spend on coffee this month" → question, spend_by_description, month, descriptionKeyword coffee
"show my Uber expenses this week" → question, spend_by_description, week, descriptionKeyword Uber
"how much on UPI this month" → question, spend_by_method, month, paymentMethod UPI
"how many cash payments this week" → question, spend_by_method, week, paymentMethod Cash
"what's my budget" → question, budget_status
"last 3 expenses" → question, last_expenses, limit 3
"change that to 200" → edit_last, amount 200
"make it Travel" → edit_last, category Travel
"make it UPI" → edit_last, paymentMethod UPI

Message:
`;
}
