# Reddit Markdown

Copy a Reddit post as Markdown or save it as a UTF-8 `.md` file. The Chrome extension reads the post already open in your tab. An [optional Windows helper](mcp/README.md) lets Codex browse a single Reddit tab you choose.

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

## Browse with Codex

Install the extension and follow the [Windows MCP setup guide](mcp/README.md) to register the [optional helper](https://github.com/Michionlion/reddit-markdown/releases/latest/download/RedditMarkdown-MCP.zip). Open Reddit in a dedicated tab and choose **Share this tab**. Your agent can search, browse subreddits, open posts, read Markdown and comments, and load more results. It has no tools for posting, voting or sending messages.

Sharing starts off. Click **Stop sharing** or close the tab to end access. Sessions also expire after 30 minutes. Manual exports work without Node.js or the helper.

## Privacy and permissions

Manual export reads the loaded document without making network requests. A Markdown viewer may load remote images when you open an exported file. The extension stores no post history and uses no Reddit API, proxy or analytics service.

During sharing, local MCP clients can navigate the shared tab using your Reddit session. Searches and pages load in Chrome. Your agent may send posts and comments to its model provider. Only share content you are comfortable letting the agent read.

| Chrome permission | Purpose |
| --- | --- |
| `activeTab` | Gives temporary access to the tab where you invoked the extension. |
| `scripting` | Runs the extractor in the open Reddit page. |
| `contextMenus` | Adds the right-click save command on post pages. |
| `nativeMessaging` (optional) | Lets Chrome connect to the local helper when you start sharing. |

## Tests

Use Python 3.9 or newer for packaging tests and Node.js 24 with npm for browser tests. Playwright is a development dependency. The tests serve synthetic HTML locally and require no Reddit account.

```sh
python3 -m unittest discover -s tests
npm ci
npm ci --prefix mcp --ignore-scripts
npx playwright install chromium --no-shell
npm test
npm test --prefix mcp
```

## Releases

Push a version tag such as `v1.2.3` or `1.2.3` to run the tests and publish a GitHub release. The tag supplies the version in the packaged manifest. The copy in the checkout stays unchanged. A tag like `v1.2.3-beta.1` creates a prerelease and keeps the suffix in Chrome’s display name.

Each release includes two ZIPs, both with the MIT license. `RedditMarkdown.zip` contains the Chrome extension. `RedditMarkdown-MCP.zip` contains the optional Windows installer, helper source, dependency lockfile and setup instructions. Rerunning the workflow updates both ZIPs and preserves existing release notes.

To build both archives locally, run `python3 scripts/package.py v1.2.3` from a Git checkout with Python 3.9 or newer. The script writes the archives to `dist/`.

## License

[MIT License](LICENSE) © 2026 Michionlion
