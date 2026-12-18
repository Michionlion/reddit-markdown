// Check the tab before injecting. The content script also checks its own URL
// in case the tab navigates between a user gesture and script execution.
export async function exportTab(tab, { download = false } = {}) {
  if (!tab?.id || !/^https?:\/\/(?:[\w-]+\.)*reddit\.com\//i.test(tab.url || "")) {
    return { error: "Open a Reddit post, then click the extension again." };
  }
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPost,
      args: [download],
    });
    if (frame?.result) return frame.result;
  } catch {
    // The tab may have closed or changed during the export.
  }
  return { error: "Couldn’t read this tab. Reload the Reddit post and try again." };
}

// Chrome serializes only this function for executeScript. All DOM helpers
// must live inside it, independent of the popup and service worker.
export function readPost(download = false) {
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();
  const reddit = (host) => /(^|\.)reddit\.com$/i.test(host);
  const pathPattern = /^\/(?:(?:r|user)\/([^/]+)\/)?comments\/([a-z0-9]+)(?=\/|$)(?:\/[^/]*)?/i;
  const route = location.pathname.match(pathPattern);
  if (!reddit(location.hostname) || !route || !/^https?:$/.test(location.protocol)) {
    return { error: "Open a Reddit post, then click the extension again." };
  }
  const id = route[2].toLowerCase();
  const post = findPost();
  const missing = { error: "Couldn’t find the post. Let Reddit finish loading, then try again." };
  if (!post) return missing;

  const find = (selector) => post.querySelector(selector);
  const attr = (name) => post.getAttribute(name);
  const title = clean(
    attr("post-title") ||
      find('h1, [slot="title"], a.title, [data-testid="post-title"]')?.textContent,
  );
  if (!title) return missing;
  const permalink = findPermalink();
  const original = "https://www.reddit.com" + permalink[0].replace(/\/?$/, "/");
  const sub = clean(
    attr("subreddit-prefixed-name") ||
      attr("subreddit-name") ||
      attr("data-subreddit") ||
      find("a.subreddit")?.textContent ||
      (original.includes("/r/") ? permalink[1] : ""),
  ).replace(/^\/?r\//i, "");
  const author = clean(
    attr("author") || attr("data-author") || find("a.author, [slot=author-name]")?.textContent,
  ).replace(/^\/?u\//i, "");
  const stamp = attr("created-timestamp") || find(".tagline time[datetime]")?.dateTime;
  const meta = [];
  if (/^[\w-]+$/.test(sub)) meta.push(`[r/${sub}](https://www.reddit.com/r/${sub}/)`);
  if (/^[\w-]+$/.test(author)) meta.push(`[u/${author}](https://www.reddit.com/user/${author}/)`);
  if (stamp && /^\d{4}-\d\d-\d\d/.test(stamp)) meta.push(stamp.slice(0, 10));
  meta.push(`[Original post](${destination(original)})`);

  const body = findBody();
  const text = body ? contents(body).trim() : "";
  const type = attr("post-type")?.toLowerCase();
  const media = mediaLinks();
  if (!text && !media.length && (type === "text" || post.classList.contains("self"))) {
    return {
      error: "No post text is available. Expand the post or wait for it to load, then try again.",
    };
  }

  const markdown =
    [`# ${escapeText(title)}`, meta.join(" · "), ...media, text].filter(Boolean).join("\n\n") +
    "\n";
  const filename = filenameFor(title);
  if (!download) return { title, sub, author, markdown, filename };

  const a = document.createElement("a");
  a.download = filename;
  a.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return { saved: true };

  // Match the post in the address bar, even if a recommendation comes first.
  function findPost() {
    const candidates = [
      ...document.querySelectorAll(
        'shreddit-post, #siteTable .thing.link, .thing.link[data-fullname], [data-test-id="post-content"], .Post[id]',
      ),
    ].filter((node) => !node.closest("shreddit-comment, aside, [hidden], [aria-hidden=true]"));
    const exact = candidates.find((el) => postId(el) === id);
    if (exact) return exact;
    if (candidates.length === 1 && !postId(candidates[0])) return candidates[0];
  }

  function postId(node) {
    const raw =
      node.getAttribute("data-fullname") ||
      node.getAttribute("thingid") ||
      node.getAttribute("post-id") ||
      node.id;
    const permalink = node.getAttribute("permalink") || node.getAttribute("data-permalink");
    return (
      raw.match(/(?:^|_)t3_([a-z0-9]+)$/i)?.[1] ||
      permalink?.match(/\/comments\/([a-z0-9]+)/i)?.[1] ||
      node.getAttribute("post-id") ||
      ""
    ).toLowerCase();
  }

  function findPermalink() {
    const options = [
      attr("permalink"),
      attr("data-permalink"),
      find("a.comments")?.href,
      document.querySelector('link[rel="canonical"]')?.href,
    ];
    for (const candidate of options) {
      const href = url(candidate);
      if (!href) continue;
      const link = new URL(href);
      const match = link.pathname.match(pathPattern);
      if (reddit(link.hostname) && match?.[2].toLowerCase() === id) return match;
    }
    return route;
  }

  function findBody() {
    // Flair can use the same rich text classes as the post.
    const area =
      find("shreddit-post-text-body") ||
      find('[slot="text-body"]') ||
      find('#post-text, [data-testid="post-content-body"], .usertext-body');
    if (area) return area.querySelector('[id$="-post-rtjson-content"], .md') || area;
    return (
      find(`#t3_${id}-post-rtjson-content`) ||
      (!post.matches("shreddit-post") && find(".RichTextJSON-root"))
    );
  }

  function mediaLinks() {
    const links = [];
    const target = url(
      attr("content-href") ||
        attr("data-url") ||
        find('a.title[href], a[slot="outbound-link"], [data-testid="outbound-link"]')?.href,
    );
    if (target && !isSelf(target)) {
      const picture = type === "image" || /\.(?:png|jpe?g|webp|gif|avif)(?:$|[?#])/i.test(target);
      if (!text.includes(`](${destination(target)})`)) {
        const label = picture ? "Image" : type === "video" ? "Video" : "Link";
        links.push(`${picture ? "!" : ""}[${label}](${destination(target)})`);
      }
    }
    if (type === "gallery" || (type === "image" && !links.length)) {
      const images = new Set();
      for (const img of post.querySelectorAll(
        'gallery-carousel img, shreddit-gallery img, [slot="post-media-container"] img, [slot="post-media"] img, img#post-image',
      )) {
        const href = url(img.closest("a[href]")?.href);
        const src =
          (href && !isSelf(href) && href) || url(img.currentSrc || img.getAttribute("src"));
        if (src && !images.has(src) && !text.includes(`](${destination(src)})`)) {
          images.add(src);
          links.push(
            `![${escapeText(clean(img.alt) || "Image " + images.size)}](${destination(src)})`,
          );
        }
      }
    }
    return links;
  }

  function filenameFor(value) {
    const stem = Array.from(
      value.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " "),
    )
      .slice(0, 96)
      .join("")
      .trim()
      .replace(/[ .]+$/, "");
    return `${stem || "Reddit post"} - ${id}.md`;
  }

  function isSelf(value) {
    const link = new URL(value);
    return (
      reddit(link.hostname) &&
      new RegExp(`/(?:comments|gallery)/${id}(?:/|$)`, "i").test(link.pathname)
    );
  }

  function url(raw) {
    if (!raw?.trim()) return "";
    try {
      let link = new URL(raw, location.href);
      if (link.hostname === "out.reddit.com" && link.searchParams.get("url")) {
        link = new URL(link.searchParams.get("url"));
      }
      return /^(https?|mailto):$/.test(link.protocol) ? link.href : "";
    } catch {
      return "";
    }
  }

  function destination(href) {
    return href.replace(/[()|<>\\]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  }

  function escapeText(value) {
    return value
      .replace(/&(?=[#\w]+;)/g, "&amp;")
      .replace(/[\\`*[\]<>~]|(?<!\w)_|_(?!\w)/g, "\\$&")
      .replace(/^(\s*)(#{1,6}|[-+])(?=\s|$)/, "$1\\$2")
      .replace(/^(\s*\d+)([.)])(?=\s)/, "$1\\$2");
  }

  function ignored(node) {
    return (
      node.style?.display === "none" ||
      node.matches(
        "script, style, template, noscript, button, svg, form, input, textarea, nav, aside, [hidden], [aria-hidden=true], shreddit-comment, shreddit-post, .sr-only",
      )
    );
  }

  // Join blocks separately so indentation and newlines inside code survive.
  function contents(element) {
    const blocks = [];
    let inline = "";
    function flush() {
      if (inline.trim()) blocks.push(inline.trim());
      inline = "";
    }
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        inline += escapeText(node.data.replace(/[\s\u00a0]+/g, " "));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || ignored(node)) continue;
      if (
        node.matches(
          "p, div, section, article, h1, h2, h3, h4, h5, h6, hr, pre, blockquote, ul, ol, table, figure, figcaption, details, summary",
        )
      ) {
        flush();
        const block = render(node).trim();
        if (block) blocks.push(block);
      } else {
        inline += render(node);
      }
    }
    if (!blocks.length) return inline;
    flush();
    return blocks.join("\n\n");
  }

  function code(node) {
    const tag = node.localName;
    const value = (node.querySelector("code") || node).textContent.replace(/\r\n?/g, "\n");
    const longest = (value.match(/`+/g) || []).reduce((n, seq) => Math.max(n, seq.length), 0);
    const fence = "`".repeat(Math.max(tag === "pre" ? 3 : 1, longest + 1));
    if (tag === "pre") {
      const lang = node.querySelector("code")?.className?.match(/language-([\w#+-]+)/)?.[1] || "";
      return fence + lang + "\n" + value.replace(/\n$/, "") + "\n" + fence;
    }
    const pad = /^`|`$|^ .* $/.test(value) ? " " : "";
    return fence + pad + value + pad + fence;
  }

  function list(node) {
    const ordered = node.localName === "ol";
    let counter = node.start ?? 1;
    return [...node.children]
      .filter((el) => el.localName === "li" && !ignored(el))
      .map((li) => {
        if (li.hasAttribute("value")) counter = li.value;
        const bullet = ordered ? counter++ + ". " : "- ";
        const value = contents(li)
          .trim()
          .replace(/\n\n(?=(?:- |\d+\. ))/g, "\n");
        return bullet + value.replace(/\n(?=.)/g, "\n" + " ".repeat(bullet.length));
      })
      .join("\n");
  }

  function table(node) {
    const rows = [...node.rows]
      .filter((row) => !ignored(row))
      .map((row) =>
        [...row.cells]
          .filter((cell) => !ignored(cell))
          .map((cell) => contents(cell).trim().replace(/\n+/g, "<br>").replace(/\|/g, "\\|")),
      );
    if (!rows.length) return "";
    const width = Math.max(...rows.map((r) => r.length));
    rows.splice(1, 0, Array(width).fill("---"));
    return rows
      .map((row) => "| " + Array.from({ length: width }, (_, i) => row[i] || "").join(" | ") + " |")
      .join("\n");
  }

  function render(node) {
    const tag = node.localName;
    if (tag === "br") return "  \n";
    if (tag === "hr") return "---";
    if (tag === "pre" || tag === "code") return code(node);
    if (tag === "ul" || tag === "ol") return list(node);
    if (tag === "table") return table(node);
    if (tag === "img") {
      const src = url(node.currentSrc || node.getAttribute("src") || node.dataset.src);
      const alt = escapeText(clean(node.alt));
      return src ? `![${alt}](${destination(src)})` : alt;
    }
    const raw = contents(node);
    const value = raw.trim();
    if (tag === "a") {
      const href = url(node.getAttribute("href"));
      return href ? `[${value || escapeText(href)}](${destination(href)})` : raw;
    }
    if (!value) return raw;
    if (/^h[1-6]$/.test(tag)) return "#".repeat(Number(tag[1])) + " " + value;
    if (tag === "blockquote")
      return value
        .split("\n")
        .map((line) => (line ? "> " + line : ">"))
        .join("\n");
    if (node.matches("shreddit-spoiler, .md-spoiler-text, .spoiler")) return ">!" + value + "!<";
    if (tag === "sup" || tag === "sub") return `<${tag}>${value}</${tag}>`;
    const wrap = {
      strong: "**",
      b: "**",
      em: "*",
      i: "*",
      del: "~~",
      s: "~~",
      strike: "~~",
      figcaption: "*",
    }[tag];
    if (typeof wrap === "string") {
      return (/^\s/.test(raw) ? " " : "") + wrap + value + wrap + (/\s$/.test(raw) ? " " : "");
    }
    return raw;
  }
}
