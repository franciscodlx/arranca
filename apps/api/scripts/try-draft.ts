/**
 * Prueba manual del borrador con Muse (Meta Model API; consume tokens de tu cuenta de Meta).
 *   pnpm --filter @arranca/api draft:try "cambiar calentador de 6 litros, 3200 más 800 de instalación"
 * Requiere MUSE_API_KEY en el .env de la raíz (dev.meta.ai → API keys).
 */
import { DraftQuote } from '../src/application/use-cases/draft-quote.js';
import { MuseQuoteDrafter, type MuseReasoningEffort } from '../src/infrastructure/ai/muse-quote-drafter.js';

const text = process.argv.slice(2).join(' ') || 'Cambiar calentador de 6 litros, 3200 más 800 de instalación';
const model = process.env['MUSE_MODEL'] ?? 'muse-spark-1.3';
const reasoningEffort = (process.env['MUSE_REASONING_EFFORT'] ?? 'minimal') as MuseReasoningEffort;
const drafter = new MuseQuoteDrafter({
  apiKey: process.env['MUSE_API_KEY'] ?? '',
  model,
  reasoningEffort,
  ...(process.env['MUSE_BASE_URL'] ? { baseUrl: process.env['MUSE_BASE_URL'] } : {}),
});
const started = performance.now();
// Sin respaldo: queremos ver el error real de Muse si falla.
const result = await new DraftQuote(drafter).execute(text);
console.log(JSON.stringify(result, null, 2));
console.log(`\n${model} (esfuerzo ${reasoningEffort}) · ${Math.round(performance.now() - started)} ms`);
