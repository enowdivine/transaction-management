-- Integrity rules the database enforces itself.
--
-- The API already validates both of these. That protects the API. It does not
-- protect the table from a backfill script, a second service, or a statement
-- typed into psql, and a transaction for zero or a negative amount is not a
-- row this system can give a meaning to. A CHECK makes the bad row impossible
-- rather than merely unlikely.
--
-- Written by hand because Prisma's schema language has no CHECK constraint.
-- Prisma ignores constraints it cannot model when it diffs, so this does not
-- show up as drift.

-- An amount is a positive number of minor units. Zero is not a transaction.
ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_amountMinor_positive"
  CHECK ("amountMinor" > 0);

-- The SHAPE of an ISO 4217 code: three capital letters. Deliberately not the
-- allow-list of supported currencies. Which currencies the product accepts is
-- a business decision that changes without a migration; what a currency code
-- looks like is a property of the standard and does not change at all.
ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_currency_iso4217_shape"
  CHECK ("currency" ~ '^[A-Z]{3}$');
