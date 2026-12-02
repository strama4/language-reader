import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const LANGS = [
  { code: 'en-US', name: 'English', native: 'English' },
  { code: 'es-ES', name: 'Spanish', native: 'Español' },
  { code: 'fr-FR', name: 'French', native: 'Français' },
  { code: 'de-DE', name: 'German', native: 'Deutsch' },
  { code: 'it-IT', name: 'Italian', native: 'Italiano' },
  { code: 'pt-BR', name: 'Portuguese', native: 'Português' },
  { code: 'nl-NL', name: 'Dutch', native: 'Nederlands' },
  { code: 'sv-SE', name: 'Swedish', native: 'Svenska' },
  { code: 'pl-PL', name: 'Polish', native: 'Polski' },
  { code: 'tr-TR', name: 'Turkish', native: 'Türkçe' },
  { code: 'el-GR', name: 'Greek', native: 'Ελληνικά' },
  { code: 'ru-RU', name: 'Russian', native: 'Русский' },
  { code: 'uk-UA', name: 'Ukrainian', native: 'Українська' },
  { code: 'ar-SA', name: 'Arabic', native: 'العربية' },
  { code: 'hi-IN', name: 'Hindi', native: 'हिन्दी' },
  { code: 'id-ID', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'vi-VN', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'ja-JP', name: 'Japanese', native: '日本語' },
  { code: 'ko-KR', name: 'Korean', native: '한국어' },
  { code: 'zh-CN', name: 'Chinese (Mandarin)', native: '中文' },
];

const EXAMPLES = {
  'es-ES': 'Cuando llegué a la ciudad, llovía a cántaros y no tenía ni idea de dónde estaba mi hotel. Un señor muy amable me ofreció su paraguas y me acompañó hasta la puerta. Me quedé de piedra: nadie me había tratado así en años.',
  'fr-FR': "Quand je suis arrivé en ville, il pleuvait à verse et je ne savais pas du tout où se trouvait mon hôtel. Un monsieur très gentil m'a prêté son parapluie et m'a accompagné jusqu'à la porte. J'étais bouche bée : personne ne m'avait traité ainsi depuis des années.",
  'de-DE': 'Als ich in der Stadt ankam, regnete es in Strömen und ich hatte keine Ahnung, wo mein Hotel war. Ein sehr netter Herr lieh mir seinen Regenschirm und begleitete mich bis zur Tür. Ich war sprachlos: So hatte mich seit Jahren niemand mehr behandelt.',
  'it-IT': "Quando sono arrivato in città, pioveva a dirotto e non avevo la minima idea di dove fosse il mio albergo. Un signore gentilissimo mi ha prestato il suo ombrello e mi ha accompagnato fino alla porta. Sono rimasto senza parole: nessuno mi trattava così da anni.",
  'pt-BR': 'Quando cheguei à cidade, chovia a cântaros e eu não fazia ideia de onde ficava o meu hotel. Um senhor muito simpático emprestou-me o guarda-chuva e acompanhou-me até à porta. Fiquei de boca aberta: ninguém me tratava assim há anos.',
  'ja-JP': '町に着いたとき、土砂降りの雨で、ホテルがどこにあるのか全くわかりませんでした。とても親切な男性が傘を貸してくれて、入り口まで一緒に歩いてくれました。何年もこんなふうに優しくされたことがなかったので、言葉が出ませんでした。',
};
const EXAMPLE_VALUES = Object.values(EXAMPLES);
const byCode = (code) => LANGS.find((language) => language.code === code) || LANGS[0];

function load(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function splitParagraphs(source, language) {
  const paragraphs = source.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  let segmenter = null;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
  } catch {
    // Older browsers fall back to basic punctuation splitting below.
  }

  let id = 0;
  return paragraphs.map((paragraph) => {
    const sentences = [];
    if (segmenter) {
      for (const item of segmenter.segment(paragraph)) {
        if (item.segment.trim()) sentences.push({ id: id++, text: item.segment });
      }
    } else {
      const parts = paragraph.match(/[^.!?。！？]+[.!?。！？]?/g) || [paragraph];
      parts.forEach((part) => {
        if (part.trim()) sentences.push({ id: id++, text: part });
      });
    }
    return sentences;
  });
}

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

function describeApiError(message) {
  if (!message) return 'The response was interrupted. Please try again.';
  return message;
}

function useSpeechVoices() {
  const [voices, setVoices] = useState([]);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return undefined;
    const update = () => setVoices(synth.getVoices());
    update();
    synth.addEventListener?.('voiceschanged', update);
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  return voices;
}

export default function App() {
  const hasTTS = typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && 'SpeechSynthesisUtterance' in window;

  const [studyLang, setStudyLang] = useState(() => load('marg.study', 'es-ES'));
  const [nativeLang, setNativeLang] = useState(() => load('marg.native', 'en-US'));
  const [rate, setRate] = useState(() => Number.parseFloat(load('marg.rate', '0.85')) || 0.85);
  const [voiceURI, setVoiceURI] = useState(() => load('marg.voice', ''));
  const [sourceText, setSourceText] = useState(() => load('marg.text', EXAMPLES['es-ES']));
  const [mode, setMode] = useState('read');
  const [playing, setPlaying] = useState(null);
  const [selection, setSelection] = useState(null);
  const [note, setNote] = useState(null);
  const [apiState, setApiState] = useState('checking');
  const [apiModel, setApiModel] = useState('');
  const [apiMessage, setApiMessage] = useState('');

  const readerRef = useRef(null);
  const abortRef = useRef(null);
  const noteIdRef = useRef(0);
  const playTokenRef = useRef(0);
  const toolbarLockRef = useRef(0);
  const flatRef = useRef([]);

  const voicesAll = useSpeechVoices();
  const study = byCode(studyLang);
  const native = byCode(nativeLang);
  const voices = useMemo(() => {
    const prefix = studyLang.split('-')[0].toLowerCase();
    const normalize = (voice) => voice.lang.toLowerCase().replace('_', '-');
    return voicesAll
      .filter((voice) => normalize(voice).split('-')[0] === prefix)
      .sort((a, b) => (
        Number(normalize(b) === studyLang.toLowerCase())
        - Number(normalize(a) === studyLang.toLowerCase())
      ));
  }, [voicesAll, studyLang]);
  const voice = voices.find((item) => item.voiceURI === voiceURI) || voices[0] || null;

  const paragraphs = useMemo(
    () => splitParagraphs(sourceText, studyLang),
    [sourceText, studyLang],
  );
  flatRef.current = paragraphs.flat();
  const isExample = EXAMPLE_VALUES.includes(sourceText);
  const noteLines = note ? note.text.split('\n').map((line) => line.trim()).filter(Boolean) : [];
  const noteBusy = Boolean(note && ['loading', 'streaming'].includes(note.status));

  useEffect(() => { localStorage.setItem('marg.study', studyLang); }, [studyLang]);
  useEffect(() => { localStorage.setItem('marg.native', nativeLang); }, [nativeLang]);
  useEffect(() => { localStorage.setItem('marg.rate', String(rate)); }, [rate]);
  useEffect(() => { localStorage.setItem('marg.voice', voiceURI); }, [voiceURI]);
  useEffect(() => { localStorage.setItem('marg.text', sourceText); }, [sourceText]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        setApiModel(data.model || '');
        setApiState(data.configured ? 'ready' : 'off');
        setApiMessage(data.configured ? '' : 'Add your API key to .env to enable Claude features.');
      })
      .catch(() => {
        if (!active) return;
        setApiState('off');
        setApiMessage('The local API server is not running. Start the app with npm run dev.');
      });
    return () => { active = false; };
  }, []);

  const stop = useCallback(() => {
    playTokenRef.current += 1;
    if (hasTTS) window.speechSynthesis.cancel();
    setPlaying(null);
  }, [hasTTS]);

  const makeUtterance = useCallback((text, rateOverride) => {
    const utterance = new SpeechSynthesisUtterance(text.trim());
    utterance.lang = voice ? voice.lang : studyLang;
    if (voice) utterance.voice = voice;
    utterance.rate = rateOverride || rate;
    return utterance;
  }, [rate, studyLang, voice]);

  const playFrom = useCallback((startIndex) => {
    if (!hasTTS) return;
    const token = ++playTokenRef.current;
    window.speechSynthesis.cancel();
    const run = (index) => {
      if (token !== playTokenRef.current) return;
      const list = flatRef.current;
      if (index >= list.length) {
        setPlaying(null);
        return;
      }
      setPlaying({ kind: 'sentence', id: list[index].id });
      const utterance = makeUtterance(list[index].text);
      utterance.onend = () => run(index + 1);
      utterance.onerror = () => {
        if (token === playTokenRef.current) setPlaying(null);
      };
      window.speechSynthesis.speak(utterance);
    };
    window.setTimeout(() => run(startIndex), 60);
  }, [hasTTS, makeUtterance]);

  const speakOnce = useCallback((text, tag, rateOverride) => {
    if (!hasTTS || !text?.trim()) return;
    if (playing?.kind === tag) {
      stop();
      return;
    }
    const token = ++playTokenRef.current;
    window.speechSynthesis.cancel();
    setPlaying({ kind: tag });
    window.setTimeout(() => {
      if (token !== playTokenRef.current) return;
      const utterance = makeUtterance(text, rateOverride);
      utterance.onend = () => {
        if (token === playTokenRef.current) setPlaying(null);
      };
      utterance.onerror = () => {
        if (token === playTokenRef.current) setPlaying(null);
      };
      window.speechSynthesis.speak(utterance);
    }, 60);
  }, [hasTTS, makeUtterance, playing, stop]);

  useEffect(() => {
    stop();
  }, [studyLang, sourceText, stop]);

  useEffect(() => () => {
    if (hasTTS) window.speechSynthesis.cancel();
    abortRef.current?.abort();
  }, [hasTTS]);

  const captureSelection = useCallback(() => {
    const currentSelection = window.getSelection();
    const reader = readerRef.current;
    if (!currentSelection || currentSelection.rangeCount === 0 || currentSelection.isCollapsed || !reader) {
      if (Date.now() < toolbarLockRef.current) return;
      setSelection(null);
      return;
    }
    const range = currentSelection.getRangeAt(0);
    const selectedText = currentSelection.toString().trim();
    if (!selectedText || selectedText.length > 400 || !reader.contains(range.commonAncestorContainer)) {
      setSelection(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    const startElement = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer;
    const paragraph = startElement?.closest?.('[data-para]');
    setSelection({
      text: selectedText,
      context: paragraph ? paragraph.textContent : selectedText,
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left + rect.width / 2,
    });
  }, []);

  useEffect(() => {
    let timer;
    const handler = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(captureSelection, 220);
    };
    document.addEventListener('selectionchange', handler);
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', handler);
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
  }, [captureSelection]);

  useEffect(() => {
    if (mode !== 'read') setSelection(null);
  }, [mode]);

  const runAI = async (kind) => {
    if (!selection || apiState !== 'ready') return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const id = ++noteIdRef.current;
    const phrase = selection.text;
    const context = (selection.context || '').slice(0, 1200);
    setNote({ id, kind, phrase, text: '', status: 'loading', error: '' });

    const prompt = buildPrompt(kind, study.name, native.name, phrase, context);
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
  };

  const closeNote = () => {
    abortRef.current?.abort();
    noteIdRef.current += 1;
    setNote(null);
  };

  const changeStudy = (code) => {
    setStudyLang(code);
    setSelection(null);
    if (isExample && EXAMPLES[code]) setSourceText(EXAMPLES[code]);
  };

  const toolbar = selection && mode === 'read' ? (() => {
    const above = selection.top > 64;
    const top = above ? selection.top - 48 : selection.bottom + 10;
    const left = Math.min(Math.max(selection.left, 145), window.innerWidth - 145);
    return (
      <div
        role="toolbar"
        aria-label="Actions for the highlighted phrase"
        className="selection-toolbar"
        onPointerDown={() => { toolbarLockRef.current = Date.now() + 900; }}
        onMouseDown={(event) => event.preventDefault()}
        style={{ top: `${top}px`, left: `${left}px` }}
      >
        {apiState === 'ready' && (
          <>
            <button type="button" onClick={() => runAI('simplify')} className="toolbar-button">☷ <span>Simplify</span></button>
            <button type="button" onClick={() => runAI('translate')} className="toolbar-button">文 <span>Translate</span></button>
          </>
        )}
        {hasTTS && (
          <>
            <button type="button" onClick={() => speakOnce(selection.text, 'selected')} aria-label="Listen" title="Listen" className="toolbar-button icon-only">
              {playing?.kind === 'selected' ? '■' : '◖))'}
            </button>
            <button type="button" onClick={() => speakOnce(selection.text, 'slow', 0.55)} aria-label="Listen slowly" title="Listen slowly" className="toolbar-button icon-only">
              {playing?.kind === 'slow' ? '■' : '🐌'}
            </button>
          </>
        )}
      </div>
    );
  })() : null;

  const panelClass = note
    ? 'notes-panel notes-panel-active'
    : 'notes-panel notes-panel-empty';

  return (
    <div className="app-shell">
      <header className="page-header">
        <div>
          <h1>Marginalia</h1>
          <p>Read in the language you’re learning. Highlight what you don’t know yet.</p>
        </div>
        <div className={`api-status ${apiState}`} title={apiMessage || `Connected to ${apiModel}`}>
          <span className="status-dot" />
          {apiState === 'checking' ? 'Connecting to Claude…' : apiState === 'ready' ? 'Claude ready' : 'Claude not configured'}
        </div>
      </header>

      {apiState === 'off' && (
        <div className="setup-notice" role="status">
          <strong>Claude features are not connected.</strong> {apiMessage || 'Check your local .env file and restart the server.'}
          <span>Reading and text-to-speech still work without an API key.</span>
        </div>
      )}

      <section className="settings" aria-label="Settings">
        <div className="field">
          <label htmlFor="study-language">I’m studying</label>
          <select id="study-language" value={studyLang} onChange={(event) => changeStudy(event.target.value)}>
            {LANGS.map((language) => <option key={language.code} value={language.code}>{language.name}{language.native !== language.name ? ` · ${language.native}` : ''}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="native-language">Translate into</label>
          <select id="native-language" value={nativeLang} onChange={(event) => setNativeLang(event.target.value)}>
            {LANGS.map((language) => <option key={language.code} value={language.code}>{language.name}{language.native !== language.name ? ` · ${language.native}` : ''}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="voice-select">Voice</label>
          {voices.length > 0 ? (
            <select id="voice-select" value={voice?.voiceURI || ''} onChange={(event) => setVoiceURI(event.target.value)}>
              {voices.map((item) => <option key={item.voiceURI} value={item.voiceURI}>{item.name} ({item.lang})</option>)}
            </select>
          ) : (
            <div id="voice-select" className="field-message">
              {hasTTS ? `No ${study.name} voice installed. The browser default will be used.` : 'Speech is not supported in this browser.'}
            </div>
          )}
        </div>
        <div className="field speed-field">
          <label htmlFor="speech-rate">Speed · {rate.toFixed(2)}×</label>
          <input id="speech-rate" type="range" min="0.5" max="1.25" step="0.05" value={rate} onChange={(event) => setRate(Number.parseFloat(event.target.value))} />
        </div>
      </section>

      <div className="workspace">
        <main className="reader-card">
          <div className="reader-toolbar">
            <div className="view-tabs" role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={mode === 'read'} onClick={() => setMode('read')}>Read</button>
              <button type="button" role="tab" aria-selected={mode === 'edit'} onClick={() => setMode('edit')}>Edit text</button>
            </div>
            {isExample && <span className="example-tag">Example text</span>}
            {mode === 'read' && paragraphs.length > 0 && hasTTS && (
              <button type="button" onClick={() => (playing?.kind === 'sentence' ? stop() : playFrom(0))} className="primary-button read-all-button">
                {playing?.kind === 'sentence' ? '■ Stop' : '▶ Read aloud'}
              </button>
            )}
          </div>

          <div className="reader-content">
            {mode === 'read' ? (
              paragraphs.length === 0 ? (
                <div className="empty-reader">
                  <h2>Nothing to read yet.</h2>
                  <p>Paste a paragraph in {study.name} to begin. You can highlight any phrase afterwards to get an explanation or a translation.</p>
                  <button type="button" className="primary-button" onClick={() => setMode('edit')}>Add text</button>
                </div>
              ) : (
                <div ref={readerRef} lang={studyLang.split('-')[0]} className="reading-area">
                  {paragraphs.map((sentences, paragraphIndex) => (
                    <div key={paragraphIndex} data-para="1" className="reading-paragraph">
                      <button
                        type="button"
                        onClick={() => sentences.length && playFrom(sentences[0].id)}
                        disabled={!hasTTS || sentences.length === 0}
                        aria-label="Read aloud from this paragraph"
                        title="Read from here"
                        className="paragraph-play"
                      >▶</button>
                      <p className="reading-text">
                        {sentences.map((sentence) => (
                          <span
                            key={sentence.id}
                            className={playing?.kind === 'sentence' && playing.id === sentence.id ? 'currently-speaking' : ''}
                          >{sentence.text}</span>
                        ))}
                      </p>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="edit-area">
                <label htmlFor="source-text">Text in {study.name}</label>
                <textarea
                  id="source-text"
                  value={sourceText}
                  lang={studyLang.split('-')[0]}
                  onChange={(event) => setSourceText(event.target.value)}
                  placeholder={`Paste or type something in ${study.name}…`}
                />
                <div className="edit-actions">
                  {EXAMPLES[studyLang] && <button type="button" className="secondary-button" onClick={() => setSourceText(EXAMPLES[studyLang])}>Load example</button>}
                  <button type="button" className="secondary-button" onClick={() => setSourceText('')}>Clear</button>
                  <button type="button" className="primary-button done-button" onClick={() => setMode('read')}>Done, start reading</button>
                </div>
              </div>
            )}
          </div>
        </main>

        <aside className={panelClass} aria-label="Notes">
          <div className="notes-heading">
            <h2>Notes</h2>
            {note && <button type="button" onClick={closeNote} aria-label="Close notes" className="close-button">×</button>}
          </div>
          {!note ? (
            <div className="notes-help">
              {apiState === 'off' ? (
                <p>{apiMessage || 'Add an Anthropic API key to enable explanations and translations.'}</p>
              ) : (
                <>
                  <p>Highlight a word or phrase in the text.</p>
                  <p><strong>Simplify</strong> explains it in easier {study.name}.</p>
                  <p><strong>Translate</strong> gives it in {native.name}.</p>
                </>
              )}
              {hasTTS
                ? <p>The play button beside each paragraph reads from there. Use the ear and snail buttons on a highlight to hear it normally or slowly.</p>
                : <p>Your browser does not support speech synthesis, so reading aloud is unavailable.</p>}
            </div>
          ) : (
            <div className="note-content" aria-live="polite">
              <div className="note-phrase-row">
                <p className="note-phrase" lang={studyLang.split('-')[0]}>“{note.phrase}”</p>
                {hasTTS && (
                  <button type="button" onClick={() => speakOnce(note.phrase, 'phrase')} aria-label="Listen to the phrase" title="Listen" className="round-button">
                    {playing?.kind === 'phrase' ? '■' : '◖))'}
                  </button>
                )}
              </div>
              <p className="note-kicker">{note.kind === 'simplify' ? `In simpler ${study.name}` : `In ${native.name}`}</p>
              {note.status === 'loading' && <p className="thinking">Claude is thinking…</p>}
              {note.kind === 'translate' && noteLines.length > 0 && (
                <>
                  <p className="translation-result">{noteLines[0]}</p>
                  {noteLines.slice(1).map((line, index) => <p key={index} className="note-secondary">{line}</p>)}
                </>
              )}
              {note.kind === 'simplify' && noteLines.length > 0 && (
                <>
                  {noteLines.map((line, index) => (
                    <p key={index} lang={studyLang.split('-')[0]} className={line.startsWith('→') ? 'example-sentence' : 'simplified-line'}>{line}</p>
                  ))}
                  {note.status === 'done' && hasTTS && (
                    <button type="button" onClick={() => speakOnce(note.text.replace(/^→\s*/gm, ''), 'note')} className="secondary-button listen-note-button">
                      {playing?.kind === 'note' ? '■ Stop' : '◖)) Listen to this'}
                    </button>
                  )}
                </>
              )}
              {note.status === 'error' && (
                <div className="error-area">
                  <p>{describeApiError(note.error)}</p>
                  <button type="button" onClick={() => runAI(note.kind)} className="secondary-button">Try again</button>
                </div>
              )}
              {noteBusy && <p className="streaming-hint">Response appears as Claude writes…</p>}
            </div>
          )}
        </aside>
      </div>
      {note && <div className="mobile-panel-spacer" aria-hidden="true" />}
      {toolbar}
      <footer className="page-footer">Your text stays in this browser. Claude receives only the selected phrase and its surrounding paragraph when you choose Simplify or Translate.</footer>
    </div>
  );
}
