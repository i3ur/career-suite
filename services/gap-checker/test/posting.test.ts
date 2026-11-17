import assert from "node:assert/strict";
import { test } from "vitest";
import { asLocalPath, asUrl, htmlToText, isPrivateAddress, jobPostingFromJsonLd, visibleText } from "../src/posting.ts";

test("only a bare http(s) URL counts as a URL", () => {
  assert.equal(asUrl("  https://jobs.example.com/1  ")?.hostname, "jobs.example.com");
  assert.equal(asUrl("See https://jobs.example.com/1 for details"), null);
  assert.equal(asUrl("file:///etc/passwd"), null);
  assert.equal(asUrl("Senior engineer, TypeScript"), null);
});

test("private and local addresses are blocked", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "0.0.0.0"]) {
    assert.equal(isPrivateAddress(a), true, a);
  }
  for (const a of ["140.82.112.3", "2606:4700::6810:84e5", "::ffff:8.8.8.8"]) {
    assert.equal(isPrivateAddress(a), false, a);
  }
});

test("reads a JobPosting from JSON-LD, including escaped HTML", () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: "Other" },
      {
        "@type": "JobPosting",
        title: "AI Engineer",
        hiringOrganization: { "@type": "Organization", name: "Acme" },
        jobLocation: { "@type": "Place", address: { addressLocality: "Berlin", addressCountry: "DE" } },
        description: "&lt;p&gt;Build RAG systems.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;TypeScript&lt;/li&gt;&lt;/ul&gt;",
      },
    ],
  })}</script></head><body></body></html>`;
  const job = jobPostingFromJsonLd(html);
  assert.equal(job?.title, "AI Engineer");
  assert.match(job!.text, /Company: Acme/);
  assert.match(job!.text, /Location: Berlin, DE/);
  assert.match(job!.text, /Build RAG systems\.\n\n?- TypeScript/);
  assert.doesNotMatch(job!.text, /<|&lt;/);
});

test("no JobPosting means null", () => {
  assert.equal(jobPostingFromJsonLd(`<script type="application/ld+json">{"@type":"WebSite"}</script>`), null);
  assert.equal(jobPostingFromJsonLd(`<script type="application/ld+json">{broken</script>`), null);
});

test("visible text drops scripts, styles and navigation", () => {
  const text = visibleText(
    `<html><body><nav>Menu</nav><script>var x = 1;</script><style>p{}</style><h1>Role</h1><p>Must know Node &amp; React.</p></body></html>`,
  );
  assert.equal(text, "Role\nMust know Node & React.");
  assert.equal(htmlToText("a&nbsp;b &#8211; c &#x2014; d"), "a b – c — d");
});

test("a pasted absolute or ~ path counts as a local path", () => {
  assert.equal(asLocalPath("/Users/me/jd.md"), "/Users/me/jd.md");
  assert.equal(asLocalPath("  '/Users/me/my jd.txt' "), "/Users/me/my jd.txt");
  assert.equal(asLocalPath("/Users/me/my\\ jd.txt"), "/Users/me/my jd.txt");
  assert.equal(asLocalPath("file:///Users/me/jd%201.html"), "/Users/me/jd 1.html");
  assert.match(asLocalPath("~/jd.txt")!, /^\/.+\/jd\.txt$/);
  assert.match(asLocalPath("applications/deloitte/job/jd (1).md")!, /^\/.+\/applications\/deloitte\/job\/jd \(1\)\.md$/);
  assert.equal(asLocalPath("We want a senior engineer"), null);
  assert.equal(asLocalPath("/Users/me/jd.md\nmore text"), null);
});
