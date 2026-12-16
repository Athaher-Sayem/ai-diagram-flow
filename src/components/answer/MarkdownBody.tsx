"use client";

import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

function MarkdownCodeBlock({ children }: { children?: ReactNode }) {
  let language = "code";
  let code: ReactNode = children;

  if (isValidElement(children)) {
    const props = children.props as { className?: string; children?: ReactNode };
    const match = /language-([\w+#.-]+)/.exec(props.className ?? "");
    if (match) language = match[1];
    code = props.children;
  }

  return (
    <div className="md-code-card">
      <div className="md-code-head">
        <span>{language}</span>
        <span>code block</span>
      </div>
      <pre tabIndex={0} aria-label={`${language} code block`}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  pre: ({ children }) => <MarkdownCodeBlock>{children}</MarkdownCodeBlock>,
  a: ({ href, children, title }) => {
    const safeHref =
      typeof href === "string" && /^(https?:|mailto:)/i.test(href) ? href : undefined;
    return (
      <a
        href={safeHref}
        title={title}
        target={safeHref ? "_blank" : undefined}
        rel={safeHref ? "noopener noreferrer" : undefined}
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="md-table-wrap">
      <table>{children}</table>
    </div>
  ),
};

/** Renders model-written Markdown with raw HTML skipped and sanitized. */
export function MarkdownBody({ children }: { children: string }) {
  return (
    <div className="answer-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        skipHtml
        components={MARKDOWN_COMPONENTS}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
