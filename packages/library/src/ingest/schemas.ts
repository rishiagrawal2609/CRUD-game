import { Double, Int32, ObjectId } from 'mongodb';
import { z } from 'zod';
import { GENRES } from '../words.js';

const objectId = z.instanceof(ObjectId, { message: 'expected an ObjectId ({"$oid": …})' });
const int32 = z.instanceof(Int32, { message: 'expected an Int32 ({"$numberInt": …})' });
const double = z.instanceof(Double, { message: 'expected a Double ({"$numberDouble": …})' });
const date = z.date({ message: 'expected a date ({"$date": …})' });
const memberNo = z.string().regex(/^M-\d{4}$/);

const isbn13 = z.string().refine((value) => {
  const digits = value.replace(/-/g, '');
  if (!/^97[89]\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(digits[12]);
}, 'expected a valid ISBN-13');

const rating = z.object({ memberNo, score: int32, text: z.string().optional() }).strict();

const book = z
  .object({
    _id: objectId,
    isbn: isbn13,
    title: z.string().min(1),
    authors: z
      .array(z.string().min(1))
      .min(1)
      .refine((names) => new Set(names).size === names.length, 'authors contains duplicates'),
    genre: z.enum(GENRES),
    tags: z.array(z.string()),
    year: int32,
    pages: int32,
    language: z.string().length(2),
    publisher: z.string().optional(),
    format: z
      .object({
        type: z.enum(['paperback', 'hardcover', 'ebook', 'audiobook']),
        minutes: int32.optional(),
      })
      .strict(),
    branch: z.string().min(1),
    copies: int32,
    available: int32,
    holdsCount: int32,
    status: z.enum(['available', 'checked_out', 'lost', 'withdrawn', 'damaged']),
    loanPeriodDays: int32,
    replacementCost: double,
    legacyShelfCode: z.string().optional(),
    isbn10: z
      .string()
      .regex(/^\d{9}[\dX]$/)
      .optional(),
    repairFee: double.optional(),
    ratings: z.array(rating),
    addedAt: date,
  })
  .strict()
  .refine((b) => b.available.value <= b.copies.value, { message: 'available exceeds copies' });

const member = z
  .object({
    _id: objectId,
    memberNo,
    name: z.string().min(1),
    email: z.string().email(),
    address: z.object({ street: z.string(), city: z.string(), postcode: z.string() }).strict(),
    joined: date,
    membership: z.enum(['standard', 'student', 'premium']),
    finesDue: double,
    phone: z.string().nullable().optional(),
    borrowedCount: int32,
    preferences: z.object({ newsletter: z.boolean(), genres: z.array(z.enum(GENRES)) }).strict(),
  })
  .strict();

const loan = z
  .object({
    _id: objectId,
    loanId: int32,
    memberId: objectId,
    memberNo,
    branch: z.string().min(1),
    status: z.enum(['active', 'returned', 'overdue']),
    checkedOutAt: date,
    items: z
      .array(
        z
          .object({
            isbn: isbn13,
            title: z.string(),
            dueDate: date,
            returnedAt: date.optional(),
            renewals: int32,
            lateFee: double,
          })
          .strict(),
      )
      .min(1),
    totalFees: double,
  })
  .strict();

const hold = z
  .object({ _id: objectId, isbn: isbn13, memberNo, branch: z.string().min(1), requestedAt: date })
  .strict();

const day = z.string().regex(/^(\d{2}:\d{2}-\d{2}:\d{2}|closed)$/);
const branch = z
  .object({
    _id: z.string().min(1),
    city: z.string(),
    openHours: z
      .object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day })
      .strict(),
    seats: int32,
    opened: int32,
  })
  .strict();

const counter = z.object({ _id: z.string().min(1), seq: int32 }).strict();

const meta = z
  .object({
    _id: z.literal('dataset'),
    datasetVersion: z.string(),
    generatedFor: date,
    seed: int32,
    counts: z.record(int32),
  })
  .strict();

/** dirty_books is deliberately inconsistent (L3-06/L3-07), so only `_id` is enforced. */
const dirtyBook = z.object({ _id: objectId }).passthrough();

export const SCHEMAS: Record<string, z.ZodTypeAny> = {
  books: book,
  starter_books: book,
  workshop_books: book,
  catalog_large: book,
  dirty_books: dirtyBook,
  members: member,
  loans: loan,
  holds: hold,
  branches: branch,
  counters: counter,
  meta,
};
