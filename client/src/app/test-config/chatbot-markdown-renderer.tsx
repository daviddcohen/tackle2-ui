import * as React from "react";

/**
 * What the stand-in rendered, in order (each message's Markdown source), so
 * tests can tell which messages rendered again.
 */
export const markdownRenders: (string | undefined)[] = [];

/**
 * Stand-in for PatternFly Chatbot's Markdown renderer (see setupTests.ts):
 * a message shows its Markdown source as text, the images in it unless
 * `hasNoImages`, and a link in it with `linkProps` over the renderer's own
 * attributes, as the renderer does.
 */
const MarkdownRenderer: React.FC<{
  content?: string;
  hasNoImages?: boolean;
  linkProps?: React.AnchorHTMLAttributes<HTMLAnchorElement>;
}> = ({ content, hasNoImages = false, linkProps }) => {
  markdownRenders.push(content);
  const [, alt, src] = /!\[(.*?)\]\((.*?)\)/.exec(content ?? "") ?? [];
  const [, label, href] = /(?<!!)\[(.*?)\]\((.*?)\)/.exec(content ?? "") ?? [];
  return (
    <div data-testid="markdown">
      {content}
      {src != null && !hasNoImages && <img alt={alt} src={src} />}
      {href != null && (
        <a href={href} rel="nofollow" {...linkProps}>
          {label}
        </a>
      )}
    </div>
  );
};

export default MarkdownRenderer;
