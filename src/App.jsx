import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LanguageSettings, { getLanguageByCode } from './components/LanguageSettings.jsx';
import VoiceSettings from './components/VoiceSettings.jsx';
import { describeApiError, runAI } from './utils/runAI.js';
import { expandSelectionToWordBoundaries } from './utils/wordSelection.js';

const EXAMPLES = {
  'es-ES': 'Cuando llegué a la ciudad, llovía a cántaros y no tenía ni idea de dónde estaba mi hotel. Un señor muy amable me ofreció su paraguas y me acompañó hasta la puerta. Me quedé de piedra: nadie me había tratado así en años.',
  'fr-FR': "Quand je suis arrivé en ville, il pleuvait à verse et je ne savais pas du tout où se trouvait mon hôtel. Un monsieur très gentil m'a prêté son parapluie et m'a accompagné jusqu'à la porte. J'étais bouche bée : personne ne m'avait traité ainsi depuis des années.",
  'de-DE': 'Als ich in der Stadt ankam, regnete es in Strömen und ich hatte keine Ahnung, wo mein Hotel war. Ein sehr netter Herr lieh mir seinen Regenschirm und begleitete mich bis zur Tür. Ich war sprachlos: So hatte mich seit Jahren niemand mehr behandelt.',
  'it-IT': "Quando sono arrivato in città, pioveva a dirotto e non avevo la minima idea di dove fosse il mio albergo. Un signore gentilissimo mi ha prestato il suo ombrello e mi ha accompagnato fino alla porta. Sono rimasto senza parole: nessuno mi trattava così da anni.",
  'pt-BR': 'Quando cheguei à cidade, chovia a cântaros e eu não fazia ideia de onde ficava o meu hotel. Um senhor muito simpático emprestou-me o guarda-chuva e acompanhou-me até à porta. Fiquei de boca aberta: ninguém me tratava assim há anos.',
  'ja-JP': '町に着いたとき、土砂降りの雨で、ホテルがどこにあるのか全くわかりませんでした。とても親切な男性が傘を貸してくれて、入り口まで一緒に歩いてくれました。何年もこんなふうに優しくされたことがなかったので、言葉が出ませんでした。',
};
const EXAMPLE_VALUES = Object.values(EXAMPLES);
const TOUCH_SELECTION_DELAY = 140;
const SCROLL_GESTURE_THRESHOLD = 6;
const SELECTION_GESTURE_THRESHOLD = 10;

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

function caretPositionAtPoint(x, y) {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };

  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

function setTouchSelection(anchor, focus) {
  const currentSelection = window.getSelection();
  if (!currentSelection) return;
  if (typeof currentSelection.setBaseAndExtent === 'function') {
    currentSelection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    return;
  }
  if (typeof currentSelection.extend === 'function') {
    currentSelection.collapse(anchor.node, anchor.offset);
    currentSelection.extend(focus.node, focus.offset);
  }
}

function pointIsInsideSelection(point, expectedText) {
  const currentSelection = window.getSelection();
  if (
    !currentSelection
    || currentSelection.rangeCount === 0
    || currentSelection.isCollapsed
    || currentSelection.toString().trim() !== expectedText
  ) return false;
  const range = currentSelection.getRangeAt(0);
  return typeof range.comparePoint === 'function' && range.comparePoint(point.node, point.offset) === 0;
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
  const selectionGestureRef = useRef(null);
  const selectionIdRef = useRef(0);
  const lastCapturedSelectionRef = useRef(null);
  const lastSpokenSelectionRef = useRef(null);
  const flatRef = useRef([]);

  const voicesAll = useSpeechVoices();
  const study = getLanguageByCode(studyLang);
  const native = getLanguageByCode(nativeLang);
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
        setApiMessage(data.configured ? '' : 'Set ANTHROPIC_API_KEY in the server environment to enable Claude features.');
      })
      .catch(() => {
        if (!active) return;
        setApiState('off');
        setApiMessage('The API is unavailable. Check your local server or Netlify deployment.');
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

  const playText = useCallback((text, tag, rateOverride) => {
    if (!hasTTS || !text?.trim()) return;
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
  }, [hasTTS, makeUtterance]);

  const speakOnce = useCallback((text, tag, rateOverride) => {
    if (!hasTTS || !text?.trim()) return;
    if (playing?.kind === tag) {
      stop();
      return;
    }
    playText(text, tag, rateOverride);
  }, [hasTTS, playText, playing, stop]);

  useEffect(() => {
    stop();
  }, [studyLang, sourceText, stop]);

  useEffect(() => () => {
    if (hasTTS) window.speechSynthesis.cancel();
    abortRef.current?.abort();
  }, [hasTTS]);

  const runAIRequest = useCallback((kind, targetSelection) => runAI({
    kind,
    selection: targetSelection,
    apiState,
    study: study.name,
    native: native.name,
    abortRef,
    noteIdRef,
    setNote,
  }), [apiState, native.name, study.name]);

  const captureSelection = useCallback((forceNewSelection = false) => {
    const currentSelection = window.getSelection();
    const reader = readerRef.current;
    if (!currentSelection || currentSelection.rangeCount === 0 || currentSelection.isCollapsed || !reader) {
      lastCapturedSelectionRef.current = null;
      setSelection(null);
      return;
    }
    const range = expandSelectionToWordBoundaries(currentSelection, studyLang);
    if (!range) {
      lastCapturedSelectionRef.current = null;
      setSelection(null);
      return;
    }
    const selectedText = currentSelection.toString().trim();
    if (!selectedText || selectedText.length > 400 || !reader.contains(range.commonAncestorContainer)) {
      lastCapturedSelectionRef.current = null;
      setSelection(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    const startElement = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer;
    const paragraph = startElement?.closest?.('[data-para]');
    const context = paragraph ? paragraph.textContent : selectedText;
    const position = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left + rect.width / 2,
      rangeStartNode: range.startContainer,
      rangeStartOffset: range.startOffset,
      rangeEndNode: range.endContainer,
      rangeEndOffset: range.endOffset,
    };
    const previous = lastCapturedSelectionRef.current;
    const sameRange = previous
      && previous.text === selectedText
      && previous.rangeStartNode === position.rangeStartNode
      && previous.rangeStartOffset === position.rangeStartOffset
      && previous.rangeEndNode === position.rangeEndNode
      && previous.rangeEndOffset === position.rangeEndOffset;
    const isNewSelection = forceNewSelection || !sameRange;
    const id = isNewSelection ? ++selectionIdRef.current : previous.id;
    if (isNewSelection) {
      abortRef.current?.abort();
      noteIdRef.current += 1;
      setNote(null);
    }
    lastCapturedSelectionRef.current = { id, text: selectedText, ...position };
    setSelection({ id, text: selectedText, context, ...position });
  }, [studyLang]);

  const handleSelectionPointerDown = useCallback((event) => {
    if (!event.target.closest?.('.reading-text')) return;
    if (event.pointerType !== 'touch' && event.button !== 0) return;
    const point = caretPositionAtPoint(event.clientX, event.clientY);
    if (!point || !readerRef.current?.contains(point.node)) return;
    const translateOnTap = Boolean(selection && pointIsInsideSelection(point, selection.text));
    if (event.pointerType !== 'touch' && !translateOnTap) return;

    event.preventDefault();
    const gesture = {
      pointerId: event.pointerId,
      anchor: point,
      startX: event.clientX,
      startY: event.clientY,
      translateOnTap,
      mode: translateOnTap ? 'tap' : 'pending',
      lastPoint: point,
      lastClientY: event.clientY,
    };
    selectionGestureRef.current = gesture;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!translateOnTap) {
      gesture.timer = window.setTimeout(() => {
        const activeGesture = selectionGestureRef.current;
        if (activeGesture?.pointerId !== event.pointerId || activeGesture.mode !== 'pending') return;
        activeGesture.mode = 'selecting';
        setTouchSelection(activeGesture.anchor, activeGesture.lastPoint);
      }, TOUCH_SELECTION_DELAY);
    }
  }, [selection]);

  const handleSelectionPointerMove = useCallback((event) => {
    const gesture = selectionGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.preventDefault();
    const point = caretPositionAtPoint(event.clientX, event.clientY);
    if (point && readerRef.current?.contains(point.node)) gesture.lastPoint = point;

    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    const verticalScrollIntent = Math.abs(deltaY) >= SCROLL_GESTURE_THRESHOLD
      && Math.abs(deltaY) > Math.abs(deltaX);

    if (gesture.mode === 'scrolling') {
      window.scrollBy(0, gesture.lastClientY - event.clientY);
      gesture.lastClientY = event.clientY;
      return;
    }
    if (gesture.mode === 'pending' && verticalScrollIntent) {
      window.clearTimeout(gesture.timer);
      gesture.mode = 'scrolling';
      window.scrollBy(0, gesture.startY - event.clientY);
      gesture.lastClientY = event.clientY;
      return;
    }
    if (gesture.mode === 'tap') {
      if (!verticalScrollIntent && Math.hypot(deltaX, deltaY) < SELECTION_GESTURE_THRESHOLD) return;
      window.clearTimeout(gesture.timer);
      gesture.translateOnTap = false;
      if (verticalScrollIntent) {
        gesture.mode = 'scrolling';
        window.scrollBy(0, gesture.startY - event.clientY);
        gesture.lastClientY = event.clientY;
        return;
      }
      gesture.mode = 'selecting';
    }
    if (gesture.mode === 'selecting' && point && readerRef.current?.contains(point.node)) {
      setTouchSelection(gesture.anchor, point);
    }
  }, []);

  const finishSelectionPointer = useCallback((event) => {
    const gesture = selectionGestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    event.preventDefault();
    window.clearTimeout(gesture.timer);
    selectionGestureRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (gesture.translateOnTap && selection) {
      runAIRequest('translate', selection);
      return;
    }
    if (gesture.mode === 'scrolling') return;
    if (gesture.mode === 'pending') {
      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;
      if (Math.hypot(deltaX, deltaY) < SELECTION_GESTURE_THRESHOLD || Math.abs(deltaY) > Math.abs(deltaX)) return;
      const point = caretPositionAtPoint(event.clientX, event.clientY) || gesture.lastPoint;
      setTouchSelection(gesture.anchor, point);
    }
    if (gesture.mode === 'selecting' || gesture.mode === 'pending') captureSelection(true);
  }, [captureSelection, runAIRequest, selection]);

  const cancelSelectionPointer = useCallback((event) => {
    const gesture = selectionGestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    window.clearTimeout(gesture.timer);
    selectionGestureRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (gesture.mode === 'selecting') captureSelection(true);
  }, [captureSelection]);

  useEffect(() => {
    let timer;
    const handler = () => {
      if (selectionGestureRef.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!selectionGestureRef.current) captureSelection();
      }, 220);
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
    if (mode !== 'read') {
      lastCapturedSelectionRef.current = null;
      setSelection(null);
    }
  }, [mode]);

  const closeNote = () => {
    abortRef.current?.abort();
    noteIdRef.current += 1;
    setNote(null);
  };

  const changeStudy = (code) => {
    setStudyLang(code);
    lastCapturedSelectionRef.current = null;
    setSelection(null);
    if (isExample && EXAMPLES[code]) setSourceText(EXAMPLES[code]);
  };

  useEffect(() => {
    if (selection && mode === 'read' && lastSpokenSelectionRef.current !== selection.id) {
      lastSpokenSelectionRef.current = selection.id;
      playText(selection.text, 'selected');
    }
  }, [mode, playText, selection]);

  const selectionResult = note && selection && mode === 'read' && note.phrase === selection.text
    ? (() => {
      const width = Math.min(320, window.innerWidth - 24);
      const halfWidth = width / 2;
      const left = Math.min(
        Math.max(selection.left, halfWidth + 12),
        window.innerWidth - halfWidth - 12,
      );
      const placeAbove = selection.top > Math.min(240, window.innerHeight * 0.5);
      const resultTop = placeAbove ? selection.top - 10 : selection.bottom + 10;
      return (
        <div
          className="selection-result"
          role="status"
          aria-live="polite"
          onMouseDown={(event) => event.preventDefault()}
          style={{
            top: `${Math.min(Math.max(resultTop, 12), window.innerHeight - 12)}px`,
            left: `${left}px`,
            transform: placeAbove ? 'translate(-50%, -100%)' : 'translateX(-50%)',
          }}
        >
          <p className="note-kicker">In {native.name}</p>
          {note.status === 'loading' && <p className="thinking">Claude is thinking…</p>}
          {note.kind === 'translate' && noteLines.length > 0 && (
            <>
              <p className="translation-result">{noteLines[0]}</p>
              {noteLines.slice(1).map((line, index) => <p key={index} className="note-secondary">{line}</p>)}
            </>
          )}
          {note.status === 'error' && (
            <div className="error-area">
              <p>{describeApiError(note.error)}</p>
              <button type="button" onClick={() => runAIRequest(note.kind, selection)} className="secondary-button">Try again</button>
            </div>
          )}
          {noteBusy && <p className="streaming-hint">Response appears as Claude writes…</p>}
        </div>
      );
    })()
    : null;

  return (
    <div className="app-shell">
      <header className="page-header">
        <div>
          <h1>Marginalia</h1>
          <p>Read in the language you’re learning. Select a phrase to hear it; click or tap it again to translate.</p>
        </div>
        <div className={`api-status ${apiState}`} title={apiMessage || `Connected to ${apiModel}`}>
          <span className="status-dot" />
          {apiState === 'checking' ? 'Connecting to Claude…' : apiState === 'ready' ? 'Claude ready' : 'Claude not configured'}
        </div>
      </header>

      {apiState === 'off' && (
        <div className="setup-notice" role="status">
          <strong>Claude features are not connected.</strong> {apiMessage || 'Configure ANTHROPIC_API_KEY for the server, then restart or redeploy.'}
          <span>Reading and text-to-speech still work without an API key.</span>
        </div>
      )}

      <section className="settings" aria-label="Settings">
        <LanguageSettings
          studyLang={studyLang}
          nativeLang={nativeLang}
          onStudyChange={changeStudy}
          onNativeChange={setNativeLang}
        />
        <VoiceSettings
          hasTTS={hasTTS}
          studyName={study.name}
          voices={voices}
          voice={voice}
          onVoiceChange={setVoiceURI}
          rate={rate}
          onRateChange={setRate}
        />
      </section>

      <div className="workspace">
        <main className="reader-card">
          <div className="reader-toolbar">
            <div className="view-tabs" role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={mode === 'read'} onClick={() => setMode('read')}>Read</button>
              <button type="button" role="tab" aria-selected={mode === 'edit'} onClick={() => setMode('edit')}>Edit text</button>
            </div>
            {isExample && <span className="example-tag">Example text</span>}
          </div>

          <div className="reader-content">
            {mode === 'read' ? (
              paragraphs.length === 0 ? (
                <div className="empty-reader">
                  <h2>Nothing to read yet.</h2>
                  <p>Paste a paragraph in {study.name} to begin. Select a phrase to hear it, then click or tap it again to translate it.</p>
                  <button type="button" className="primary-button" onClick={() => setMode('edit')}>Add text</button>
                </div>
              ) : (
                <div
                  ref={readerRef}
                  lang={studyLang.split('-')[0]}
                  className="reading-area"
                  onPointerDown={handleSelectionPointerDown}
                  onPointerMove={handleSelectionPointerMove}
                  onPointerUp={finishSelectionPointer}
                  onPointerCancel={cancelSelectionPointer}
                  onContextMenu={(event) => {
                    if (window.matchMedia('(pointer: coarse)').matches) event.preventDefault();
                  }}
                >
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

        <aside className="notes-panel" aria-label="Notes">
          <div className="notes-heading">
            <h2>Notes</h2>
            {note && <button type="button" onClick={closeNote} aria-label="Close notes" className="close-button">×</button>}
          </div>
          {!note ? (
            <div className="notes-help">
              {apiState === 'off' ? (
                <p>{apiMessage || 'Add an Anthropic API key to enable translations.'}</p>
              ) : (
                <>
                  {hasTTS
                    ? <p>Select a word or phrase to hear it aloud.</p>
                    : <p>Your browser does not support speech synthesis, so reading aloud is unavailable.</p>}
                  <p>Click or tap the highlighted phrase again to translate it into {native.name}.</p>
                </>
              )}
            </div>
          ) : (
            <div className="note-content">
              <div className="note-phrase-row">
                <p className="note-phrase" lang={studyLang.split('-')[0]}>“{note.phrase}”</p>
                {hasTTS && (
                  <button type="button" onClick={() => speakOnce(note.phrase, 'phrase')} aria-label="Listen to the phrase" title="Listen" className="round-button">
                    {playing?.kind === 'phrase' ? '■' : '◖))'}
                  </button>
                )}
              </div>
              <p className="note-kicker">In {native.name}</p>
              {note.status === 'loading' && <p className="thinking">Claude is thinking…</p>}
              {note.kind === 'translate' && noteLines.length > 0 && (
                <>
                  <p className="translation-result">{noteLines[0]}</p>
                  {noteLines.slice(1).map((line, index) => <p key={index} className="note-secondary">{line}</p>)}
                </>
              )}
              {note.status === 'error' && (
                <div className="error-area">
                  <p>{describeApiError(note.error)}</p>
                  <button type="button" onClick={() => runAIRequest(note.kind, selection)} className="secondary-button">Try again</button>
                </div>
              )}
              {noteBusy && <p className="streaming-hint">Response appears as Claude writes…</p>}
            </div>
          )}
        </aside>
      </div>
      {selectionResult}
      {playing?.kind === 'sentence' && (
        <button
          type="button"
          className="primary-button reading-stop-button"
          onClick={stop}
          aria-label="Stop reading"
        >■ Stop reading</button>
      )}
      <footer className="page-footer">Your text stays in this browser. Claude receives only the selected phrase and its surrounding paragraph when you tap the highlighted phrase to translate it.</footer>
    </div>
  );
}
