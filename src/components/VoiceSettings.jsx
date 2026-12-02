export default function VoiceSettings({
  hasTTS,
  studyName,
  voices,
  voice,
  onVoiceChange,
  rate,
  onRateChange,
}) {
  return (
    <>
      <div className="field">
        <label htmlFor="voice-select">Voice</label>
        {voices.length > 0 ? (
          <select
            id="voice-select"
            value={voice?.voiceURI || ''}
            onChange={(event) => onVoiceChange(event.target.value)}
          >
            {voices.map((item) => (
              <option key={item.voiceURI} value={item.voiceURI}>
                {item.name} ({item.lang})
              </option>
            ))}
          </select>
        ) : (
          <div id="voice-select" className="field-message">
            {hasTTS
              ? `No ${studyName} voice installed. The browser default will be used.`
              : 'Speech is not supported in this browser.'}
          </div>
        )}
      </div>
      <div className="field speed-field">
        <label htmlFor="speech-rate">Speed · {rate.toFixed(2)}×</label>
        <input
          id="speech-rate"
          type="range"
          min="0.5"
          max="1.25"
          step="0.05"
          value={rate}
          onChange={(event) => onRateChange(Number.parseFloat(event.target.value))}
        />
      </div>
    </>
  );
}
