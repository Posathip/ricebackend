-- Numbers now follow the office forms: monthly sequences keyed by "YYYY-MM", billing notes by "ALL".
-- Old daily keys ("YYYY-MM-DD") stay as history and never match the new periods.
ALTER TABLE "FinanceDocumentCounter" RENAME COLUMN "issuedDate" TO "period";
