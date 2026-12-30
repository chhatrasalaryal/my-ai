# My AI

A private AI assistant that runs in the browser and is hosted free on GitHub Pages. There is no server: the page talks directly to Google Gemini, OpenRouter or Groq with your own free key.

It chats, searches the web, reads pages you link, reads PDFs, pictures, CSV and text files, runs calculations, previews web pages it writes, takes voice input, and remembers facts you ask it to keep. When one free model hits its limit it moves to the next.

## Set up
1. Open the site, then **Settings and keys**.
2. Paste a free key from Google AI Studio. OpenRouter and Groq are optional backups.
3. On a phone, use the browser menu to add it to the home screen.

## Privacy
- Keys, chats and memory stay in your browser. Never commit a key to this repository.
- Messages go to the provider that answers. Free plans may use them to improve products, so keep confidential material out.
- Links it opens are fetched through r.jina.ai. Wikipedia is the backup search.
- Backups contain chats and memory, not keys.

## Libraries
marked (MIT) and DOMPurify (Apache-2.0 / MPL-2.0), in `vendor/`.
