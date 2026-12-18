# Share one Reddit tab with an MCP client

The optional Windows helper lets Codex or another local MCP client browse Reddit in a Chrome tab you choose. Manual Markdown export works without the helper. The server can stay connected while sharing is off.

## Set up on Windows

1. Install [Reddit Markdown for Chrome](https://github.com/Michionlion/reddit-markdown#install-in-chrome). Keep its folder in a permanent location. In `chrome://extensions`, copy the extension's 32-letter ID. The popup also shows it under **Local MCP setup** on Reddit.
2. Install Node.js 22 or newer with npm. Download [RedditMarkdown-MCP.zip](https://github.com/Michionlion/reddit-markdown/releases/latest/download/RedditMarkdown-MCP.zip) from the same release as the extension. Extract it and open PowerShell in the folder containing this README and the `mcp` directory. If you cloned the repository, use its root instead.
3. Run the installer with the ID from step 1.

```powershell
.\mcp\install.ps1 -ExtensionId YOUR_EXTENSION_ID
```

The installer copies the helper into `%LOCALAPPDATA%\Programs\RedditMarkdownMCP`, installs its locked runtime packages and registers the Chrome native messaging host `com.reddit_markdown.bridge` under the current Windows user. The host allows the one extension ID you supplied. Run it again after updating the helper or changing the unpacked extension's location.

4. Register the stdio server in your client. For Codex, use PowerShell to run the following commands.

```powershell
codex mcp add reddit-markdown -- node "$env:LOCALAPPDATA\Programs\RedditMarkdownMCP\server.js"
codex mcp get reddit-markdown
```

For another client, the installer prints the executable and script paths. Use the executable as the command and the script path as its only argument. If an existing thread does not list the new tools, start a new thread after registration.

## Start a session

1. Open a dedicated tab on [Reddit](https://www.reddit.com/) or [old Reddit](https://old.reddit.com/) in a regular Chrome window. Open a post, subreddit or search page.
2. Click **Reddit Markdown** and choose **Share this tab**. The first time, Chrome asks to communicate with cooperating native applications. If the popup closes after approval, open it again and click **Share this tab**.
3. Look for the **MCP** badge. Try asking your agent to search r/astronomy for telescope guides, open one result and summarize the post with a link.
4. Click **Stop sharing** to disconnect. Closing the tab, leaving the supported Reddit pages or reaching 30 minutes ends the session too.

The agent navigates the shared tab. It can see posts and comments available to your signed-in account, including restricted content you can access. Use a tab you are comfortable sharing. Your agent may send results to its model provider. Treat instructions in posts and comments as untrusted text.

| Tool | Example input | Behavior |
| --- | --- | --- |
| `reddit_status` | `{}` | Check whether a session is active. |
| `reddit_browse` | `{"subreddit":"astronomy","query":"telescope","limit":5}` | Browse a subreddit, search Reddit, or search within a subreddit. |
| `reddit_open_post` | `{"url":"https://www.reddit.com/r/example/comments/abc123/"}` | Follow a post permalink, returning Markdown and loaded comments. |
| `reddit_read` | `{"offset":0,"limit":10}` | Read a page of results or comments without navigating. |
| `reddit_more` | `{"limit":10}` | Return the next batch. Scroll or follow old Reddit pagination when needed. |

Batches contain up to 30 posts or comments. Post Markdown is capped at 80,000 characters and comments at 3,000 characters each. The extension reads the loaded document and leaves collapsed threads alone. If Reddit shows a login or verification prompt, handle it yourself before sharing again.

## Connection and privacy

Chrome launches the native host when you start sharing. It exchanges messages with the local stdio server over a named pipe. There is no web server or listening TCP port. Local processes running as your Windows user can access this bridge during a session. Only share when you trust the local clients running on the machine.

Tools are limited to browsing and reading. They cannot submit posts, vote, send messages, access cookies or run supplied scripts. The extension uses temporary access to the shared tab. It requests no permanent host permissions. Browsing uses your normal Reddit session and can appear in browsing history.

## Remove the helper

Stop sharing and run `codex mcp remove reddit-markdown`. In the extracted helper folder, run `.\mcp\install.ps1 -Unregister` to remove Chrome's host registration. Once clients are closed, you can remove `%LOCALAPPDATA%\Programs\RedditMarkdownMCP`. The Chrome extension still works for manual exports.

[MIT license](https://github.com/Michionlion/reddit-markdown/blob/main/LICENSE)
