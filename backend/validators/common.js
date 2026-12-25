const { z } = require('zod');

const id = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const money = z.coerce.number().min(0).max(10_000_000).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most two decimals');
const text = (max = 200) => z.string().trim().max(max);
const required = (max = 200) => text(max).min(1, 'This is required');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM');
const phone = z.string().trim().transform((s) => s.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\+?[0-9]{7,15}$/, 'Enter a valid mobile number'));
const optionalPhone = z.union([z.literal(''), phone]).optional();
const optionalId = z.union([id, z.null(), z.literal('').transform(() => null)]).optional();
const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const page = { page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(200).default(25), q: text(80).optional() };
const range = { from: ymd.optional(), to: ymd.optional() };
const password = z.string().min(8, 'Use at least 8 characters').max(128).refine((s) => /[a-z]/i.test(s) && /\d/.test(s), 'Use both letters and numbers');
const gstin = z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/, 'Enter a valid 15-character GSTIN')]);
const params = { params: z.object({ id }) };

module.exports = { z, id, money, text, required, ymd, hhmm, phone, optionalPhone, optionalId, bool, page, range, password, gstin, params };
