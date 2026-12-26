import React from 'react';

// Supports nested **bold *italic* bold** as well as <b>, <i>, <u>, <br>, and newlines.
const TOKEN_REGEX = /(<br\s*\/?>|\n|<b>[\s\S]*?<\/b>|<i>[\s\S]*?<\/i>|<u>[\s\S]*?<\/u>|\*\*[\s\S]+?\*\*|\*[^*\n]+?\*)/gi;

export function hasReceiptFormatCodes(text?: string | null): boolean {
  if (!text) return false;
  return /(<b>|<i>|<u>|\*\*[\s\S]+?\*\*|\*[^*\n]+?\*)/i.test(String(text));
}

/**
 * Safely renders thermal bill text with lightweight formatting cheat codes:
 *   Enter / \n / <br>       -> Line break
 *   <b>text</b> or **text** -> Bold (high-contrast 900 weight)
 *   <i>text</i> or *text*   -> Italic
 *   <u>text</u>             -> Underline
 * Pure React elements (no raw HTML injection).
 */
export function formatReceiptText(text?: string | null, keyPrefix = 'rt'): React.ReactNode {
  if (!text) return null;
  const parts = String(text).split(TOKEN_REGEX);
  return parts.map((part, idx) => {
    if (!part) return null;
    const key = `${keyPrefix}_${idx}`;
    const lower = part.toLowerCase();

    if (part === '\n' || /^<br\s*\/?>$/i.test(part)) {
      return <br key={key} />;
    }
    if (lower.startsWith('<b>') && lower.endsWith('</b>')) {
      return (
        <strong
          key={key}
          className="font-black"
          style={{ fontWeight: 900, WebkitTextStroke: '0.45px #000000' }}
        >
          {formatReceiptText(part.slice(3, -4), key)}
        </strong>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={key}
          className="font-black"
          style={{ fontWeight: 900, WebkitTextStroke: '0.45px #000000' }}
        >
          {formatReceiptText(part.slice(2, -2), key)}
        </strong>
      );
    }
    if (lower.startsWith('<i>') && lower.endsWith('</i>')) {
      return (
        <em key={key} className="italic" style={{ fontStyle: 'italic' }}>
          {formatReceiptText(part.slice(3, -4), key)}
        </em>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic" style={{ fontStyle: 'italic' }}>
          {formatReceiptText(part.slice(1, -1), key)}
        </em>
      );
    }
    if (lower.startsWith('<u>') && lower.endsWith('</u>')) {
      return (
        <span key={key} className="underline" style={{ textDecoration: 'underline' }}>
          {formatReceiptText(part.slice(3, -4), key)}
        </span>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}
