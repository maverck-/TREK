import { z } from 'zod';
const label = z.string().trim().min(1).max(180);
const date = z.iso.date().or(z.literal(''));
const money = z.number().min(0).max(10000000);
const option = z.object({
  id: z.string().regex(/^[a-zA-Z0-9-]{1,50}$/),
  title: label, country: z.string().max(60), airport: z.string().max(60),
  route: z.string().max(500), attractions: z.string().max(3000),
  costs: z.array(money.nullable()).length(5),
  notes: z.string().max(2000), source: z.string().max(1000),
  start: date, end: date,
  references: z.array(z.object({
    label: label, url: z.url({ protocol: /^https$/ }).max(1000),
  })).max(12).optional(),
  suggestedDates: z.string().max(140).optional(),
});
export const comparison = z.object({
  title: label, origin: label, start: date, end: date,
  budget: money.positive(), buffer: z.number().min(0).max(100),
  nights: z.number().int().min(1).max(90), rate: money.positive(),
  options: z.array(option).max(60),
}).refine(c => !c.start || !c.end || c.start <= c.end)
  .refine(c => new Set(c.options.map(o => o.id)).size === c.options.length)
  .refine(c => c.options.every(o => !o.start && !o.end ||
    o.start && o.end && o.start < o.end && (!c.start || o.start >= c.start) && (!c.end || o.end <= c.end)));

export const compareAddSchema = z.object({ title: label, sample: z.boolean() });
export const compareSaveSchema = z.object({ version:z.number().int(), data:comparison });
export const compareVoteSchema = z.object({ optionId:label, favorite:z.boolean(), comment:z.string().max(1000) });
export const compareJoinSchema = z.object({ code:z.uuid() });
export const compareConvertSchema = z.object({ optionId:label, version:z.number().int() });
