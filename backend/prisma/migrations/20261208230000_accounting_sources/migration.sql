-- Journal entries generated from invoices, deposits (cautions) and supplier invoices (SYSCOHADA).
ALTER TYPE "AccountingSourceType" ADD VALUE IF NOT EXISTS 'INVOICE';
ALTER TYPE "AccountingSourceType" ADD VALUE IF NOT EXISTS 'DEPOSIT';
ALTER TYPE "AccountingSourceType" ADD VALUE IF NOT EXISTS 'SUPPLIER_INVOICE';
