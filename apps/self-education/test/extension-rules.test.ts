import { describe, expect, it } from "vitest";
import { classify, siteOf } from "../extension/rules.js";
import { classifyTab, decide, initialSelection, record, recordAll, type Stats } from "../extension/learning.js";

describe("rules.classify", () => {
  const table: [string, string][] = [
    ["https://mail.google.com/mail/u/0/", "work"],
    ["https://calendar.google.com/", "work"],
    ["https://outlook.office.com/mail", "work"],
    ["https://app.slack.com/client/T/C", "work"],
    ["https://discord.com/channels/1/2", "work"],
    ["https://linear.app/i3ur/issue/IUR-1", "work"],
    ["https://acme.atlassian.net/browse/X-1", "work"],
    ["https://www.notion.so/page", "work"],
    ["https://github.com/notifications", "work"],
    ["https://github.com/pulls", "work"],
    ["https://github.com/issues", "work"],
    ["http://localhost:3000/", "work"],
    ["http://127.0.0.1:7878/", "work"],
    ["https://www.google.com/search?q=x", "work"],
    ["https://www.bing.com/search?q=x", "work"],
    ["https://duckduckgo.com/?q=x", "work"],
    ["https://example.com/login", "work"],
    ["https://example.com/oauth/authorize", "work"],
    ["https://example.com/papers/deep.pdf", "suggested"],
    ["https://arxiv.org/abs/2401.1", "suggested"],
    ["https://www.youtube.com/playlist?list=PL1", "suggested"],
    ["https://example.com/blog/hello", "suggested"],
    ["https://example.com/docs/intro", "suggested"],
    ["https://x.example.com/learn/rust", "suggested"],
    ["https://example.com/tutorial-basics", "suggested"],
    ["https://www.youtube.com/watch?v=a", "call"],
    ["https://youtu.be/a", "call"],
    ["https://github.com/i3ur/self-education", "call"],
    ["https://medium.com/@user/post", "call"],
    ["https://medium.com/p/abc", "call"],
    ["https://x.com/someone/status/1", "call"],
    ["https://www.reddit.com/r/rust/comments/1", "call"],
    ["https://news.example.com/frontpage", "other"],
  ];
  it.each(table)("%s -> %s", (url, group) => {
    expect(classify(url).group).toBe(group);
  });

  it("site keys", () => {
    expect(siteOf("https://www.example.com/a")).toEqual({ key: "example.com", hasAccount: false });
    expect(siteOf("https://github.com/i3ur/repo")).toEqual({ key: "github.com/i3ur", hasAccount: true });
    expect(siteOf("https://medium.com/@bob/x")).toEqual({ key: "medium.com/@bob", hasAccount: true });
    expect(siteOf("https://www.youtube.com/@chan/videos")).toEqual({ key: "youtube.com/@chan", hasAccount: true });
    expect(siteOf("https://www.youtube.com/watch?v=1")).toEqual({ key: "youtube.com", hasAccount: false });
    expect(siteOf("https://www.reddit.com/r/rust/x")).toEqual({ key: "reddit.com/r/rust", hasAccount: true });
  });
});

describe("learning", () => {
  const obs = (key: string, flags: boolean[]) => recordAll({}, flags.map((saved) => ({ key, saved })));

  it("needs 3 observations", () => {
    expect(decide(obs("a.com", [true, true])["a.com"])).toBeNull();
    expect(decide(obs("a.com", [true, true, true])["a.com"])).toBe("tick");
    expect(decide(obs("a.com", [false, false, false])["a.com"])).toBe("skip");
    expect(decide(obs("a.com", [true, false, true, false])["a.com"])).toBeNull();
  });

  it("recent choices weigh more", () => {
    const old = obs("a.com", [false, false, false, false, true, true, true, true, true, true]);
    expect(decide(old["a.com"])).toBe("tick");
    const flipped = obs("a.com", [true, true, true, true, false, false, false, false, false, false]);
    expect(decide(flipped["a.com"])).toBe("skip");
  });

  it("record is immutable", () => {
    const s: Stats = {};
    record(s, "a.com", true);
    expect(s).toEqual({});
  });

  it("learning overrides rules", () => {
    const skip = obs("example.com", [false, false, false]);
    expect(classifyTab("https://example.com/blog/x", skip)).toMatchObject({ group: "other", ticked: false });
    const tick = obs("news.example.com", [true, true, true]);
    expect(classifyTab("https://news.example.com/a", tick)).toMatchObject({ group: "suggested", ticked: true });
    const work = obs("linear.app", [true, true, true]);
    expect(classifyTab("https://linear.app/x", work).ticked).toBe(true);
  });

  it("rules alone: suggested ticks, others do not", () => {
    expect(classifyTab("https://example.com/blog/x")).toMatchObject({ group: "suggested", ticked: true });
    expect(classifyTab("https://news.example.com/")).toMatchObject({ group: "other", ticked: false });
    expect(classifyTab("https://mail.google.com/")).toMatchObject({ group: "work", ticked: false });
  });

  it("two youtube watch tabs stay in 'Your call' unticked, even after learning", () => {
    const stats = obs("youtube.com", [true, true, true, true]);
    for (const url of ["https://www.youtube.com/watch?v=course", "https://www.youtube.com/watch?v=cats"])
      expect(classifyTab(url, stats)).toMatchObject({ group: "call", ticked: false });
    expect(classifyTab("https://www.youtube.com/watch?v=x")).toMatchObject({ group: "call", ticked: false });
  });

  it("mixed host with an account can be learned", () => {
    const stats = obs("github.com/i3ur", [true, true, true]);
    expect(classifyTab("https://github.com/i3ur/repo", stats)).toMatchObject({ group: "suggested", ticked: true });
    expect(classifyTab("https://github.com/other/repo", stats)).toMatchObject({ group: "call", ticked: false });
  });

  it("initialSelection ticks only ticked tabs not already in the library", () => {
    const tabs = [
      { url: "https://example.com/blog/a" },
      { url: "https://example.com/blog/b" },
      { url: "https://mail.google.com/" },
      { url: "https://www.youtube.com/watch?v=x" },
    ];
    const info = new Map(tabs.map((t) => [t.url, classifyTab(t.url)]));
    const saved = new Map([["https://example.com/blog/b", "b"]]);
    expect(initialSelection(tabs, saved, info)).toEqual(["https://example.com/blog/a"]);
  });
});
