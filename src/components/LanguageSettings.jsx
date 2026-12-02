export const LANGUAGES = [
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

export function getLanguageByCode(code) {
  return LANGUAGES.find((language) => language.code === code) || LANGUAGES[0];
}

function LanguageSelect({ id, label, value, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}{language.native !== language.name ? ` · ${language.native}` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function LanguageSettings({
  studyLang,
  nativeLang,
  onStudyChange,
  onNativeChange,
}) {
  return (
    <>
      <LanguageSelect
        id="study-language"
        label="I’m studying"
        value={studyLang}
        onChange={onStudyChange}
      />
      <LanguageSelect
        id="native-language"
        label="Translate into"
        value={nativeLang}
        onChange={onNativeChange}
      />
    </>
  );
}
