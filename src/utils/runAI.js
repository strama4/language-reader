function buildPrompt(kind, study, native, phrase, context) {
  if (kind === 'simplify') {
    return [
      `You are a patient ${study} tutor. A learner is reading a text in ${study} and highlighted a phrase they do not understand.`,
      '',
      'The paragraph they are reading:',
      `"""${context}"""`,
      '',
      'The highlighted phrase:',
      `"""${phrase}"""`,
      '',
      `Explain what the phrase means in simpler ${study}, using common everyday words (CEFR A2 to B1). Write only in ${study}. Use at most three short sentences. Then add one short example sentence on a new line that starts with "→ ". Plain text only: no markdown, no headings, no translation into any other language.`,
    ].join('\n');
  }
  return [
    `Translate the highlighted ${study} phrase into ${native}, the way it is used in the paragraph below.`,
    '',
    'The paragraph:',
    `"""${context}"""`,
    '',
    'The highlighted phrase:',
    `"""${phrase}"""`,
    '',
    'Reply in plain text with no markdown, in exactly this shape:',
    `Line 1: the natural ${native} translation of the highlighted phrase only.`,
    `Line 2 (optional, only when the phrase is an idiom or its literal meaning differs): a short note in ${native}, at most 20 words.`,
  ].join('\n');
}

export function describeApiError(message) {
  if (!message) return 'The response was interrupted. Please try again.';
  return message;
}

export async function runAI({
  kind,
  selection,
  apiState,
  study,
  native,
  abortRef,
  noteIdRef,
  setNote,
}) {
  if (!selection || apiState !== 'ready') return;
  abortRef.current?.abort();
  const controller = new AbortController();
  abortRef.current = controller;
  const id = ++noteIdRef.current;
  const phrase = selection.text;
  const context = (selection.context || '').slice(0, 1200);
  setNote({ id, kind, phrase, text: '', status: 'loading', error: '' });

  const prompt = buildPrompt(kind, study, native, phrase, context);
  try {
    const response = await fetch('/api/claude', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || `Request failed (HTTP ${response.status}).`);
    }
    if (!response.body) throw new Error('Your browser could not read the streaming response.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || '';
      for (const frame of frames) {
        const dataLine = frame.split(/\r?\n/).find((line) => line.startsWith('data:'));
        if (!dataLine) continue;
        const raw = dataLine.slice(5).trim();
        if (!raw || raw === '[DONE]') continue;
        const event = JSON.parse(raw);
        if (event.error) throw new Error(event.error);
        if (typeof event.text === 'string') {
          setNote((current) => (current?.id === id
            ? { ...current, text: current.text + event.text, status: 'streaming' }
            : current));
        }
      }
    }
    setNote((current) => (current?.id === id ? { ...current, status: 'done' } : current));
  } catch (error) {
    if (error?.name === 'AbortError') return;
    setNote((current) => (current?.id === id
      ? { ...current, status: 'error', error: describeApiError(error?.message) }
      : current));
  }
}
