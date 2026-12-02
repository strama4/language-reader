const PLACEHOLDER_KEY = 'your_anthropic_api_key_here';
const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';
const MAX_BODY_BYTES = 32 * 1024;
const MAX_PROMPT_LENGTH = 10_000;

const jsonResponse = (body, status = 200) => Response.json(body, { status });
const eventChunk = (event) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);

function getErrorMessage(body, status) {
  try {
    return JSON.parse(body)?.error?.message || `Anthropic API returned HTTP ${status}.`;
  } catch {
    return `Anthropic API returned HTTP ${status}.`;
  }
}

function sendAnthropicEvent(eventText, controller) {
  const dataLine = eventText.split(/\r?\n/).find((line) => line.startsWith('data:'));
  if (!dataLine) return;
  const raw = dataLine.slice(5).trim();
  if (!raw || raw === '[DONE]') return;

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }

  if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
    controller.enqueue(eventChunk({ text: event.delta.text }));
  } else if (event.type === 'error') {
    controller.enqueue(eventChunk({ error: event.error?.message || 'Claude returned an error.' }));
  }
}

export default async function claude(request) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed.', {
      status: 405,
      headers: { Allow: 'POST' },
    });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || apiKey === PLACEHOLDER_KEY) {
    return jsonResponse({
      error: 'Set ANTHROPIC_API_KEY in the server environment to enable Claude features.',
    }, 503);
  }

  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'The request body is too large.' }, 413);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'The request body is too large.' }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'A valid JSON request body is required.' }, 400);
  }

  const prompt = body?.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return jsonResponse({ error: 'A non-empty prompt is required.' }, 400);
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return jsonResponse({ error: 'The selected text is too long.' }, 400);
  }

  let upstream;
  try {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || DEFAULT_MODEL,
        max_tokens: 700,
        stream: true,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (error) {
    const message = error?.name === 'TimeoutError'
      ? 'The request to Claude timed out. Please try again.'
      : 'Could not connect to the Anthropic API. Check your internet connection and try again.';
    return jsonResponse({ error: message }, 502);
  }

  if (!upstream.ok) {
    return jsonResponse({
      error: getErrorMessage(await upstream.text(), upstream.status),
    }, upstream.status);
  }
  if (!upstream.body) {
    return jsonResponse({ error: 'The Anthropic API returned an empty response.' }, 502);
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let clientDisconnected = false;
  const stream = new ReadableStream({
    async start(controller) {
      let buffer = '';
      try {
        while (!clientDisconnected) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop() || '';
          for (const eventText of events) {
            sendAnthropicEvent(eventText, controller);
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) sendAnthropicEvent(buffer, controller);
        if (!clientDisconnected) {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        }
      } catch {
        if (!clientDisconnected) {
          controller.enqueue(eventChunk({
            error: 'The response stream was interrupted. Please try again.',
          }));
          controller.close();
        }
      } finally {
        reader.releaseLock();
      }
    },
    cancel() {
      clientDisconnected = true;
      return reader.cancel();
    },
  });

  return new Response(stream, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
    },
  });
}
