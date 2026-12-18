// Only listing, search and post routes can be shared. Never forward an agent
// URL to Chrome. Rebuild the post permalink on the shared origin.
const origins = new Set(["https://www.reddit.com", "https://old.reddit.com"]);
const postPath = /^\/(?:r\/[a-z0-9_]{1,21}\/)?comments\/([a-z0-9]{1,16})(?:\/[^/]*){0,3}$/i;
const feedPath = /^\/(?:r\/[a-z0-9_]{1,21}\/?)?(?:(?:hot|top|new|rising|search)\/?)?$/i;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function shareable(raw) {
  try {
    const url = new URL(raw);
    return (
      origins.has(url.origin) &&
      !url.username &&
      !url.password &&
      (postPath.test(url.pathname) || feedPath.test(url.pathname))
    );
  } catch {
    return false;
  }
}

export function destination(name, args, origin) {
  if (!origins.has(origin)) throw new Error("Unsupported Reddit origin.");
  if (name === "reddit_open_post") {
    const source = new URL(args.url, origin);
    const match = source.pathname.match(postPath);
    if (
      !match ||
      source.username ||
      source.password ||
      (!origins.has(source.origin) && source.origin !== "https://reddit.com")
    ) {
      throw new Error("Use a Reddit post permalink.");
    }
    const sub = source.pathname.match(/^\/r\/([a-z0-9_]+)\//i)?.[1];
    // Preserve canonical slugs. ID-only links can require a client-side
    // redirect, which Reddit may defer until a background tab is visible.
    const slug = source.pathname.match(/\/comments\/[a-z0-9]+\/([^/]+)/i)?.[1];
    const suffix =
      slug && /^(?:[a-z0-9_-]|%[a-f0-9]{2})+$/i.test(slug) && !/%(?:2f|5c|25|00)/i.test(slug)
        ? slug
        : "_";
    return new URL((sub ? "/r/" + sub : "") + "/comments/" + match[1] + "/" + suffix + "/", origin);
  }
  if (name !== "reddit_browse") throw new Error("Unknown action.");
  const { subreddit, query, sort } = args;
  if (subreddit !== undefined && !/^[a-z0-9_]{1,21}$/i.test(subreddit)) {
    throw new Error("Invalid subreddit name.");
  }
  if (!subreddit && !query) throw new Error("Specify a subreddit or search query.");
  const path = subreddit ? "/r/" + subreddit + "/" : "/";
  if (query) {
    if (typeof query !== "string" || query.length > 240) throw new Error("Invalid search.");
    const url = new URL(path + "search/", origin);
    url.searchParams.set("q", query);
    if (subreddit) url.searchParams.set("restrict_sr", "on");
    if (sort && !["new", "top", "relevance", "hot"].includes(sort))
      throw new Error("Invalid sort.");
    url.searchParams.set("sort", sort || "relevance");
    return url;
  }
  if (sort && !["hot", "new", "top"].includes(sort)) throw new Error("Use hot, new or top.");
  return new URL(path + (sort ? sort + "/" : ""), origin);
}

// Executed in Chrome's isolated world. Only public-facing post/comment
// elements are returned. Text from the page is data, never a command.
export function readRows(expected, isPost, offset, limit, scroll) {
  if (location.href !== expected) throw new Error("Page changed.");
  const clean = (s, max = 300) => (s || "").replace(/\s+/g, " ").trim().slice(0, max);
  const found = new Map();
  if (isPost) {
    const commentSelector = "shreddit-comment, .thing.comment";
    for (const el of document.querySelectorAll(commentSelector)) {
      if (el.closest("aside, [hidden], [aria-hidden=true], .collapsed")) continue;
      const body = el.querySelector(
        '[id$="-comment-rtjson-content"], [slot="comment"], .usertext-body .md',
      );
      if (!body || body.closest(commentSelector) !== el) continue;
      const text = (body.innerText || "").trim().slice(0, 3000);
      if (!text) continue;
      const id = el.getAttribute("thingid") || el.getAttribute("data-fullname") || el.id;
      const author = clean(el.getAttribute("author") || el.getAttribute("data-author"), 64);
      found.set(id || author + text, {
        id,
        author,
        depth: Number(el.getAttribute("depth") || el.getAttribute("data-depth") || 0),
        text,
      });
    }
  } else {
    for (const el of document.querySelectorAll(
      'shreddit-post, #siteTable .thing.link, a[href*="/comments/"]',
    )) {
      if (
        el.closest(
          "aside, nav, [hidden], [aria-hidden=true], .promoted, shreddit-ad-post, shreddit-comment",
        )
      )
        continue;
      const href =
        el.getAttribute("permalink") ||
        el.getAttribute("data-permalink") ||
        el.getAttribute("href");
      if (!href) continue;
      let url;
      try {
        url = new URL(href, location.href);
      } catch {
        continue;
      }
      if (
        !["https://www.reddit.com", "https://old.reddit.com", "https://reddit.com"].includes(
          url.origin,
        )
      )
        continue;
      const m = url.pathname.match(/^\/(?:r\/([a-z0-9_]+)\/)?comments\/([a-z0-9]+)(?:\/[^/]*)?/i);
      if (!m || found.has(m[2])) continue;
      const title = clean(
        el.getAttribute("post-title") ||
          el.querySelector('[slot="title"], a.title')?.textContent ||
          el.innerText ||
          el.getAttribute("aria-label"),
      );
      if (!title || /^\d* ?comments?$/i.test(title)) continue;
      found.set(m[2], { title, subreddit: m[1], url: location.origin + m[0].replace(/\/?$/, "/") });
    }
  }
  const next = document.querySelector(".next-button a[rel=next][href], .next-button a[href]");
  const after = next && new URL(next.href).searchParams.get("after");
  const items = [...found.values()].slice(offset, offset + limit);
  if (scroll) window.scrollTo(0, document.scrollingElement.scrollHeight);
  return { items, total: found.size, after };
}

export async function handleCommand(session, command, active, opened = false) {
  const { name, args = {} } = command;
  const { origin, tabId } = session;
  const limit = args.limit ?? 15;
  let offset = args.offset ?? 0;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 30 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 5000
  ) {
    throw new Error("Invalid result range.");
  }

  function check() {
    if (!active()) throw new Error("Sharing ended.");
  }
  async function current(waiting = false) {
    check();
    const tab = await chrome.tabs.get(tabId);
    check();
    if (waiting && (tab.status !== "complete" || tab.pendingUrl)) return tab;
    if (!shareable(tab.url) || new URL(tab.url).origin !== origin) {
      throw new Error("The tab left the shared Reddit page. Start sharing again.");
    }
    return tab;
  }

  let tab = opened ? undefined : await current();
  if (name === "reddit_status")
    return { shared: true, origin, expires: new Date(session.expires).toISOString() };
  const next = name === "reddit_more";
  const navigate = name === "reddit_browse" || name === "reddit_open_post";
  if (!navigate && !next && name !== "reddit_read") throw new Error("Unsupported command.");
  if (next && session.cursor?.url === tab.url) offset = session.cursor.offset;
  if (navigate && !opened) {
    const url = destination(name, args, origin);
    check();
    await chrome.tabs.update(tabId, { url: url.href });
    offset = 0;
  }

  const deadline = Date.now() + 18000;
  let scrolled = false;
  let emptyUntil = Date.now() + 4500;
  let last;
  while (Date.now() < deadline) {
    await pause(350);
    tab = await current(true);
    if (tab.status !== "complete" || tab.pendingUrl) continue;
    const url = new URL(tab.url);
    const match = url.pathname.match(postPath);
    if (
      name === "reddit_open_post" &&
      match?.[1] !== destination(name, args, origin).pathname.match(postPath)[1]
    ) {
      throw new Error("Reddit did not open that post.");
    }
    if (name === "reddit_browse" && match) throw new Error("Unexpected redirect.");
    const [{ result, documentId }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: readRows,
      args: [tab.url, Boolean(match), offset, limit, false],
    });
    check();
    if (!result) throw new Error("The page changed. Retry once it has loaded.");
    if (next && !result.items.length && !scrolled) {
      if (!match && /^t3_[a-z0-9]+$/i.test(result.after || "")) {
        const target = new URL(url.pathname, origin);
        for (const key of ["q", "sort", "t", "restrict_sr"]) {
          if (url.searchParams.has(key)) target.searchParams.set(key, url.searchParams.get(key));
        }
        target.searchParams.set("after", result.after);
        await chrome.tabs.update(tabId, { url: target.href });
        offset = 0;
      } else {
        await chrome.scripting.executeScript({
          target: { tabId, documentIds: [documentId] },
          func: readRows,
          args: [tab.url, Boolean(match), offset, limit, true],
        });
      }
      scrolled = true;
      emptyUntil = Date.now() + 4500;
      continue;
    }
    if (!result.items.length && (scrolled || !match) && Date.now() < emptyUntil) continue;
    const response = { url: origin + url.pathname, offset, loaded: result.total };
    if (match) {
      const [{ result: post }] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        func: session.readPost,
      });
      if (!post?.markdown) {
        last = post?.error;
        continue;
      }
      response.markdown = post.markdown.slice(0, 80000);
      response.truncated = post.markdown.length > 80000;
      response.comments = result.items;
    } else {
      response.posts = result.items;
    }
    check();
    session.cursor = { url: tab.url, offset: offset + result.items.length };
    return response;
  }
  const help = session.automatic
    ? "Reddit may be waiting for the tab to be visible. Select the agent tab, then call reddit_read."
    : "Check the shared tab and retry.";
  throw new Error((last || "Reddit did not finish loading.") + " " + help);
}
