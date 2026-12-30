BEGIN;

ALTER TABLE "Expense" ADD COLUMN "title" VARCHAR(60);

UPDATE "Expense"
SET "title" = COALESCE(NULLIF(LEFT(TRIM(REGEXP_REPLACE("description", '[[:space:]]+', ' ', 'g')), 60), ''), 'Expense');

ALTER TABLE "Expense" ALTER COLUMN "title" SET NOT NULL;

COMMIT;
