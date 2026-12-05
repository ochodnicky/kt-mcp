/** Schema pieces shared by the tools and the prompts. */

import { z } from 'zod';

/**
 * A Czech-style date, dd.MM.yyyy. The pattern is published in the JSON Schema,
 * so a client sees the format before calling instead of learning it from an
 * error. Whether the day exists in the calendar is still checked by the client.
 */
export const czDate = () => z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/, 'Use the dd.MM.yyyy format, for example 05.12.2026.');
