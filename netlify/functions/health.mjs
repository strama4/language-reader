const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';
const PLACEHOLDER_KEY = 'your_anthropic_api_key_here';

export default async function health() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return Response.json({
    ok: true,
    configured: Boolean(apiKey && apiKey !== PLACEHOLDER_KEY),
    model: process.env.ANTHROPIC_MODEL || DEFAULT_MODEL,
  });
}
