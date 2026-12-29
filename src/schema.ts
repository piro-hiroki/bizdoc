import { z } from 'zod';
import { localize, getLang } from './i18n.ts';
import type { Lang } from './i18n.ts';

/** JSON Schema of a kind's data (or of layouts), with descriptions in the given language. */
export function jsonSchema(schema: z.ZodType, lang: Lang = getLang()): Record<string, unknown> {
  return localize(z.toJSONSchema(schema, { io: 'input' }), lang) as Record<string, unknown>;
}
