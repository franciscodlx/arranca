/**
 * Prueba manual del borrador con Claude (cobra tokens de la API de Anthropic, centavos por llamada).
 *   pnpm --filter @arranca/api draft:try "cambiar calentador de 6 litros, 3200 más 800 de instalación"
 * Requiere ANTHROPIC_API_KEY en el .env de la raíz (o `ant auth login`).
 */
import { DraftQuote } from '../src/application/use-cases/draft-quote.js';
import { ClaudeQuoteDrafter } from '../src/infrastructure/ai/claude-quote-drafter.js';

const text = process.argv.slice(2).join(' ') || 'Cambiar calentador de 6 litros, 3200 más 800 de instalación';
const model = process.env['ANTHROPIC_MODEL'] ?? 'claude-opus-5-5';
const started = performance.now();
const result = await new DraftQuote(new ClaudeQuoteDrafter({ model })).execute(text);
console.log(JSON.stringify(result, null, 2));
console.log(`\n${model} · ${Math.round(performance.now() - started)} ms`);
