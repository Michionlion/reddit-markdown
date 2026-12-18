# Connect Reddit Markdown to a local agent

The [full download](https://github.com/Michionlion/reddit-markdown/releases/latest/download/RedditMarkdown.zip) includes the Chrome extension and its optional helper. One download works on Windows, macOS and Linux. Exporting a post manually needs no extra software.

The helper uses **local MCP over standard input and output**. A client such as Codex starts the server on your computer. There’s no URL, account token or pairing link to send to an agent. Clients that only accept a hosted HTTP endpoint cannot connect directly.

## One-time setup

1. Extract the ZIP to a permanent folder. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the `RedditMarkdown` folder containing `manifest.json`.
2. Install [Node.js 22 or newer](https://nodejs.org/en/download) with npm. For automatic Codex registration, make sure the `codex` CLI is on your PATH.
3. Click the orange toolbar icon and choose **Connect an agent & manage tabs**. Select **Codex** or **Other MCP client**, then **Copy command**. Chrome assigns each unpacked copy an ID. The command includes yours.
4. Open a terminal in the extracted `RedditMarkdown` folder and run the copied command. If you cloned the repository, run it in the repository root instead. The helper installer uses the current user's Chrome profile location. For Chromium on Linux or macOS, append `--chromium`.
5. Click **Check helper** and approve Chrome’s native messaging prompt. This confirms Chrome can reach the installed helper. Choose how you want the agent to access Reddit, then verify the connection as described below.

### Codex

The command with `--codex` registers `reddit-markdown` in your Codex configuration. Run `codex mcp get reddit-markdown` to inspect it. If an existing thread doesn't list the tools, open a new one.

### Other MCP clients

The installer prints a JSON configuration. You can also click **Other MCP client → Check helper → Copy JSON**. Merge the `reddit-markdown` entry into your client's `mcpServers` settings. For forms that ask for a command and arguments, enter the executable path under `command` and the script path in `args`. Both paths refer to this computer.

## Choose how tabs open

- **Automatic agent tab.** Click **Enable automatic tabs** and grant Chrome access to `www.reddit.com`. A browse or open-post request creates a dedicated background tab. Later requests reuse that tab. Closing it releases the tab, and the next request can open another. The setting persists across Chrome restarts. Click **Turn off automatic tabs** to disconnect and remove the site permission.
- **Manual sharing.** Leave automatic tabs off. Open a listing or post on [Reddit](https://www.reddit.com/) or [old Reddit](https://old.reddit.com/) and choose **Share this tab**. If Chrome closes the popup during the first permission prompt, reopen it and click Share again. Stop sharing, close the tab or leave the supported pages to disconnect. Manual sharing ends after 30 minutes.

## Verify the connection

Use **Copy test prompt** in the popup or setup page and paste it into your agent. You can also simply ask it to call `reddit_status`. The check doesn't open a page.

| What you see | Meaning |
| --- | --- |
| Helper installed · Access off | Chrome reached the helper. Browsing is disabled. |
| Automatic tabs ready | A browse or open-post request can open a dedicated tab. |
| Agent tab open | Requests can use the dedicated tab. |
| Sharing until… | You authorized a specific tab for a limited time. |
| Last call from… | The client completed a tool call. Its reported name, tool and local time identify the latest activity, not a permanent connection. |

If the helper is missing, repeat setup from the extracted folder and check the extension ID. If a page loads slowly, select the agent tab and ask the agent to call `reddit_read`. Handle any login or verification prompt yourself.

## Tools

| Tool | Example input | Effect |
| --- | --- | --- |
| `reddit_status` | `{}` | Report the mode and whether a tab is open. |
| `reddit_browse` | `{"subreddit":"astronomy","query":"telescope","limit":5}` | Browse a subreddit, search Reddit or search within a subreddit. |
| `reddit_open_post` | `{"url":"https://www.reddit.com/r/example/comments/abc123/"}` | Open a Reddit permalink and return Markdown and loaded comments. |
| `reddit_read` | `{"offset":0,"limit":10}` | Read a page of results or comments without navigating. |
| `reddit_more` | `{"limit":10}` | Get the next batch, scrolling or following old Reddit pagination when needed. |

Batches contain up to 30 posts or comments. Post Markdown is capped at 80,000 characters and comments at 3,000 characters each. The extension reads the loaded document and leaves collapsed threads alone.

## Access and privacy

The extension uses your Chrome session. Local processes running as you can use the bridge while enabled, and your agent may send content to its model provider. Searches can appear in browsing history. Treat instructions in Reddit content as untrusted. Agent tools cannot post, vote, send messages, access cookies or run supplied scripts.

The native host restricts Chrome access to the extension ID used during setup. It communicates with local clients through a named pipe on Windows or a Unix socket on macOS and Linux. No TCP listener or public server is required. Automatic mode only targets a tab it created. Leaving supported routes detaches that tab.

## Update or remove

To update, replace the extension files in the same folder, reload it in Chrome and run the new setup command. Repeat setup if the extension ID changes. A [helper-only ZIP](https://github.com/Michionlion/reddit-markdown/releases/latest/download/RedditMarkdown-MCP.zip) is also available.

To remove, turn off automatic tabs or stop sharing, then remove the server from your client. For Codex use `codex mcp remove reddit-markdown`. Run `node mcp/setup.mjs --unregister` from the extracted folder, adding `--chromium` if used during setup. After closing your clients, remove the folder printed by the uninstaller. The Chrome extension still works for manual exports.

[MIT license](https://github.com/Michionlion/reddit-markdown/blob/main/LICENSE)
