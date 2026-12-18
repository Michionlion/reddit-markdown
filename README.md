# Reddit Markdown

Copy a Reddit post as Markdown or save it as a UTF-8 `.md` file. The Chrome extension reads the post already open in your tab. It runs only when you use it.

## Install in Chrome

1. [Download RedditMarkdown.zip](https://github.com/Michionlion/reddit-markdown/releases/latest/download/RedditMarkdown.zip) and extract it somewhere permanent.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the extracted folder containing `manifest.json`.
4. Pin **Reddit Markdown** from Chrome’s Extensions menu for quick access.

You can also clone this repository and load the [extension](extension/) folder directly. There’s no build step. To update an unpacked installation, replace its files and click **Reload** on the extension card.

## Export a post

Open an individual post on Reddit or old Reddit. Right-click the page and choose **Save Reddit post as Markdown**. For clipboard access, click the orange toolbar icon and choose **Copy Markdown**. Expand **Preview Markdown** to check the output first.

![Reddit Markdown popup showing the copy and save buttons and a preview of a sample post](docs/popup.png)

The export includes the title, a link to the original post, and the author, subreddit and date when available. It preserves links, headings, emphasis, nested lists, blockquotes, code and tables. Images and videos stay linked. Comments, recommendations and navigation are excluded.

The extension can only export content present in the document. If a post or gallery is collapsed, expand it and let it finish loading before exporting.

## Privacy and permissions

The extension makes no network requests, stores no post history and uses no Reddit API, proxy or analytics service. A Markdown viewer may load remote images when you open an exported file.

| Chrome permission | Purpose |
| --- | --- |
| `activeTab` | Gives temporary access to the tab where you invoked the extension. |
| `scripting` | Runs the extractor in the open Reddit page. |
| `contextMenus` | Adds the right-click save command on post pages. |

## Tests

Use Python 3.9 or newer for packaging tests and Node.js 24 with npm for browser tests. Playwright is a development dependency. The tests serve synthetic HTML locally and require no Reddit account.

```sh
python3 -m unittest discover -s tests
npm ci
npx playwright install chromium --no-shell
npm test
```

## Releases

Push a version tag such as `v1.2.3` or `1.2.3` to run the tests and publish a GitHub release. The tag supplies the version in the packaged manifest. The copy in the checkout stays unchanged. A tag like `v1.2.3-beta.1` creates a prerelease and keeps the suffix in Chrome’s display name.

The release ZIP contains the tracked files from `extension/` and the MIT license together in `RedditMarkdown/`. Rerunning the workflow for an existing release replaces only `RedditMarkdown.zip` and preserves the release notes.

To build the same ZIP locally, run `python3 scripts/package.py v1.2.3` from a Git checkout with Python 3.9 or newer. The script writes `dist/RedditMarkdown.zip`.

## License

[MIT License](LICENSE) © 2026 Michionlion
