import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(API_KEY && API_KEY !== 'your_anthropic_api_key_here'),
    model: MODEL,
  });
});

app.post('/api/claude', async (req, res) => {
  if (!API_KEY || API_KEY === 'your_anthropic_api_key_here') {
    return res.status(503).json({
      error: 'Add your Anthropic API key to the .env file, then restart the server.',
    });
  }

  const prompt = req.body?.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'A non-empty prompt is required.' });
  }
  if (prompt.length > 10_000) {
    return res.status(400).json({ error: 'The selected text is too long.' });
  }

  let upstream;
  try {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 700,
        stream: true,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    const message = error?.name === 'TimeoutError'
      ? 'The request to Claude timed out. Please try again.'
      : 'Could not connect to the Anthropic API. Check your internet connection and try again.';
    return res.status(502).json({ error: message });
  }

  if (!upstream.ok) {
    const body = await upstream.text();
    let message = `Anthropic API returned HTTP ${upstream.status}.`;
    try {
      const parsed = JSON.parse(body);
      message = parsed?.error?.message || message;
    } catch {
      // Keep the generic status message if the response is not JSON.
    }
    return res.status(upstream.status).json({ error: message });
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let clientDisconnected = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      reader.cancel().catch(() => {});
    }
  });

  try {
    while (!clientDisconnected) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';

      for (const eventText of events) {
        const dataLine = eventText.split(/\r?\n/).find((line) => line.startsWith('data:'));
        if (!dataLine) continue;
        const raw = dataLine.slice(5).trim();
        if (!raw || raw === '[DONE]') continue;

        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          continue;
        }

        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          res.write(`data: ${JSON.stringify({ text: event.delta.text })}\n\n`);
        } else if (event.type === 'error') {
          res.write(`data: ${JSON.stringify({ error: event.error?.message || 'Claude returned an error.' })}\n\n`);
        }
      }
    }

    if (!clientDisconnected && !res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } catch (error) {
    if (!clientDisconnected && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: 'The response stream was interrupted. Please try again.' })}\n\n`);
      res.end();
    }
  } finally {
    reader.releaseLock();
  }
});

// In production, serve the built Vite app from the same local server.
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'), (error) => {
    if (error) res.status(404).send('App not built yet. Run npm run build first.');
  });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Marginalia server running at http://127.0.0.1:${PORT}`);
  if (!API_KEY || API_KEY === 'your_anthropic_api_key_here') {
    console.warn('No Anthropic API key found. Add one to .env to enable Simplify and Translate.');
  }
});
