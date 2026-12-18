import { describe, expect, it } from "vitest";
import { renderMarkdown, slugifyHeading } from "@/lib/markdown";

describe("renderMarkdown: escaping", () => {
  it("escapes raw HTML so <script> becomes text", () => {
    const html = renderMarkdown('Hello <script>alert("x")</script> world');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&quot;x&quot;");
  });

  it("escapes HTML inside headings, list items and quotes too", () => {
    const html = renderMarkdown(
      ["## <img src=x onerror=alert(1)>", "", "- <b>x</b>", "1. <iframe>", "", "> <svg onload=1>"].join("\n"),
    );
    expect(html).not.toMatch(/<(img|b|iframe|svg)[\s>]/);
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;iframe&gt;");
    expect(html).toContain("&lt;svg");
  });

  it("escapes an attribute-breaking quote inside link text", () => {
    const html = renderMarkdown('[a" onmouseover="x](https://ok.example)');
    expect(html).not.toContain('" onmouseover="');
  });
});

describe("renderMarkdown: links", () => {
  it("keeps https links and marks external links rel=noopener target=_blank", () => {
    expect(renderMarkdown("[Docs](https://example.com/a?b=1&c=2)")).toBe(
      '<p><a href="https://example.com/a?b=1&amp;c=2" rel="noopener" target="_blank">Docs</a></p>',
    );
  });

  it("keeps mailto, /relative and #anchor links without target=_blank", () => {
    const html = renderMarkdown("[Mail](mailto:hi@example.com) [Up](/signup) [Jump](#faq)");
    expect(html).toContain('<a href="mailto:hi@example.com">Mail</a>');
    expect(html).toContain('<a href="/signup">Up</a>');
    expect(html).toContain('<a href="#faq">Jump</a>');
    expect(html).not.toContain("target=");
  });

  it("drops javascript: links but keeps the link text", () => {
    const html = renderMarkdown("[click me](javascript:alert)");
    expect(html).not.toMatch(/href=/);
    expect(html.toLowerCase()).not.toContain("javascript:alert\"");
    expect(html).toContain("click me");
    expect(html).not.toContain("<a");
  });

  it("drops mixed-case JAVASCRIPT: and data: links", () => {
    for (const u of ["JaVaScRiPt:alert", "data:text/html;base64,PHNjcmlwdD4=", "vbscript:x"]) {
      const html = renderMarkdown(`[t](${u})`);
      expect(html).not.toContain("<a");
      expect(html).toContain("t");
    }
  });

  it("drops protocol-relative //evil.com links but keeps the link text", () => {
    const html = renderMarkdown("[evil](//evil.com/x)");
    expect(html).not.toContain("<a");
    expect(html).not.toContain('href="//');
    expect(html).toContain("evil");
  });
});

describe("renderMarkdown: structure", () => {
  it("headings get slug ids", () => {
    const html = renderMarkdown("## 1. Find the right school!\n\n### Pricing & fees");
    expect(html).toContain('<h2 id="1-find-the-right-school">1. Find the right school!</h2>');
    expect(html).toContain('<h3 id="pricing-fees">Pricing &amp; fees</h3>');
  });

  it("heading slug ids never contain quotes or angle brackets", () => {
    const id = slugifyHeading('Say "hi" <b> it\'s');
    expect(id).toMatch(/^[a-z0-9-]*$/);
    expect(slugifyHeading("x".repeat(200))).toHaveLength(80);
  });

  it("single # and #### are not headings", () => {
    const html = renderMarkdown("# Title\n\n#### Deep");
    expect(html).not.toMatch(/<h[1-6]/);
  });

  it("renders bullet and numbered lists", () => {
    const html = renderMarkdown("- one\n- two\n\n1. first\n2. second");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
  });

  it("switching list kind without a blank line starts a new list", () => {
    const html = renderMarkdown("- a\n1. b");
    expect(html).toBe("<ul><li>a</li></ul>\n<ol><li>b</li></ol>");
  });

  it("renders paragraphs, bold, italic and quotes", () => {
    const html = renderMarkdown("Some **bold** and *it*.\nSame para.\n\n> quoted");
    expect(html).toBe(
      "<p>Some <strong>bold</strong> and <em>it</em>. Same para.</p>\n<blockquote><p>quoted</p></blockquote>",
    );
  });

  it("empty / whitespace-only input renders nothing", () => {
    expect(renderMarkdown("")).toBe("");
    expect(renderMarkdown("  \n\r\n\t\n")).toBe("");
  });
});
