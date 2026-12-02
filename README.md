# Marginalia — Language Reader

A local React app for reading in a language you're learning. Paste text, listen sentence by sentence, highlight a word or phrase, and ask Claude to simplify or translate it.

## 1. Requirements

- Node.js 20 or newer
- An Anthropic API key from <https://console.anthropic.com/settings/keys>
- VS Code (or another editor)

## 2. Open the project in VS Code

1. Download and unzip this project.
2. In VS Code, choose **File → Open Folder…** and select the `marginalia-vscode` folder.
3. Open the integrated terminal (**Terminal → New Terminal**).
4. Install the dependencies:

   ```bash
   npm install
   ```

## 3. Add your Claude API key

1. In the project root, make a copy of `.env.example` and name the copy `.env`.
2. Open `.env` and replace the placeholder with your actual key:

   ```dotenv
   ANTHROPIC_API_KEY=sk-ant-your-real-key-goes-here
   ANTHROPIC_MODEL=claude-haiku-4-5-20251001
   ```

3. Save the file.

**Keep `.env` private.** It is listed in `.gitignore`, and the API key is read only by the local Node server. Do not paste the key into `src/`, `index.html`, or any browser-side JavaScript. Do not commit or share your `.env` file.

You can change `ANTHROPIC_MODEL` to another model your Anthropic account can access. The default is Haiku 4.5, intended to keep short translations and explanations responsive.

## 4. Run the app

In the VS Code terminal:

```bash
npm run dev
```

Open <http://127.0.0.1:5173> in your browser. Keep the terminal running while you use the app. The Vite frontend and local API server start together.

## 5. Use Marginalia

- **I'm studying:** choose the language of your reading text.
- **Translate into:** choose the language for translations.
- **Voice / Speed:** choose an installed browser voice and adjust speech speed.
- **Edit text:** paste your own text or load an included sample.
- **Read:** select a sentence or paragraph play button, or use **Read aloud**.
- **Highlight:** select a word or phrase in the reading pane. Use **Simplify** for an easier explanation in the study language, or **Translate** for a translation.

Your reading text and preferences are saved in your browser's local storage. When you choose Simplify or Translate, the selected phrase and its surrounding paragraph are sent to Anthropic through the local server. The full document is not sent.

## 6. Create a production build

```bash
npm run build
npm start
```

Then open <http://127.0.0.1:3001>.

## Troubleshooting

- **Claude not configured:** make sure `.env` is in the project root, the key is valid, and you restarted `npm run dev` after editing it.
- **Authentication or model error:** check that the key is active and that your Anthropic account has access to the model named in `ANTHROPIC_MODEL`.
- **No voice available:** speech voices are provided by your operating system and browser. Install a voice for the study language or try another browser.
- **Port already in use:** close the other process using port `3001` or `5173`, then run `npm run dev` again.

## Project structure

```text
marginalia-vscode/
├── .env.example       # Copy to .env and add your API key
├── .gitignore
├── index.html
├── package.json
├── server/
│   └── index.js       # Keeps the Anthropic API key on the server
├── src/
│   ├── App.jsx        # Reader, selection, Claude actions, and speech
│   ├── main.jsx
│   └── styles.css
└── vite.config.js
```
