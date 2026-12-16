import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownBody } from "@/components/answer/MarkdownBody";

describe("MarkdownBody", () => {
  it("renders GFM markdown, lists, tables, links and fenced code safely", () => {
    const markdown = [
      "## Heading",
      "",
      "A paragraph with **bold**, `inline code`, and a [safe link](https://example.test/docs).",
      "",
      "- first item",
      "- second item",
      "",
      "| Name | Value |",
      "| --- | --- |",
      "| A | 1 |",
      "",
      "```js",
      "const answer = 42;",
      "```",
    ].join("\n");

    const { container } = render(<MarkdownBody>{markdown}</MarkdownBody>);

    expect(screen.getByRole("heading", { level: 2, name: "Heading" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("inline code").tagName).toBe("CODE");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "A" })).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "safe link" });
    expect(link).toHaveAttribute("href", "https://example.test/docs");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByText("code block")).toBeInTheDocument();
    expect(screen.getByLabelText("js code block")).toHaveTextContent("const answer = 42;");
    expect(container.querySelector(".md-code-card code")?.textContent).toContain("const answer = 42;");
  });

  it("skips raw HTML and dangerous scripts, and blocks javascript links", () => {
    const markdown = [
      "Before <script>window.__pwned = true;</script> after.",
      "",
      '<img src="x" onerror="alert(1)" />',
      "",
      "[bad link](javascript:alert(1)) and [data link](data:text/html,<script>alert(1)</script>)",
      "",
      "<iframe src=\"https://evil.example\"></iframe>",
    ].join("\n");

    const { container } = render(<MarkdownBody>{markdown}</MarkdownBody>);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("onerror");
    expect(container.innerHTML).not.toContain("javascript:");

    const links = screen.queryAllByRole("link");
    for (const link of links) {
      expect(link.getAttribute("href") ?? "").not.toMatch(/javascript:|data:/i);
    }
    expect(screen.getByText(/Before/)).toBeInTheDocument();
  });

  it("renders plain text without crashing on empty input", () => {
    const { container } = render(<MarkdownBody>{""}</MarkdownBody>);
    expect(container.querySelector(".answer-markdown")).toBeInTheDocument();
    expect(container.textContent).toBe("");
  });
});
