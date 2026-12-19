import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../lib/markdown';

function InlineRenderer({ text }: { text: string }) {
  const segments = parseInlineMarkdown(text);
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-[#F1F3F4]">
              {seg.text}
            </strong>
          );
        }
        if (seg.type === 'italic') {
          return (
            <em key={idx} className="italic text-[#E3E3E3]">
              {seg.text}
            </em>
          );
        }
        if (seg.type === 'code') {
          return (
            <code
              key={idx}
              className="font-mono text-[13px] px-1.5 py-0.5 rounded-md bg-[#282A2C] text-[#A8C7FA]"
            >
              {seg.text}
            </code>
          );
        }
        if (seg.type === 'link') {
          return (
            <a
              key={idx}
              href={seg.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#A8C7FA] underline decoration-[#A8C7FA]/45 underline-offset-2 hover:decoration-[#A8C7FA]"
            >
              {seg.label}
            </a>
          );
        }
        return <span key={idx}>{seg.text}</span>;
      })}
    </>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#1E1F20] text-[#E3E3E3]">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] text-xs text-[#C4C7C5]">
        <span className="font-mono">{lang || 'metin'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Kodu kopyala"
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[#C4C7C5] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-[#A8C7FA]" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-[13px] leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({ content }: { content: string }) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className="space-y-3.5 text-[15px] leading-[1.72] text-[#E3E3E3]">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h2
                key={index}
                className="font-display text-xl sm:text-2xl font-medium text-[#F1F3F4] pt-2"
              >
                <InlineRenderer text={block.text} />
              </h2>
            );
          }
          if (block.level === 2) {
            return (
              <h3
                key={index}
                className="font-display text-lg font-medium text-[#F1F3F4] pt-1.5"
              >
                <InlineRenderer text={block.text} />
              </h3>
            );
          }
          return (
            <h4
              key={index}
              className="font-display text-[15.5px] font-semibold text-[#F1F3F4] pt-1"
            >
              <InlineRenderer text={block.text} />
            </h4>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <p key={index}>
              <InlineRenderer text={block.text} />
            </p>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={index} className="list-disc pl-5 space-y-1.5 marker:text-[#A8C7FA]">
              {block.items.map((item, idx) => (
                <li key={idx}>
                  <InlineRenderer text={item} />
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol
              key={index}
              start={block.start ?? 1}
              className="list-decimal pl-5 space-y-1.5 tabular-nums marker:text-[#A8C7FA] marker:font-medium"
            >
              {block.items.map((item, idx) => (
                <li key={idx}>
                  <InlineRenderer text={item} />
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'code') {
          return <CodeBlock key={index} lang={block.lang} code={block.code} />;
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={index}
              className="border-l-2 border-[#A8C7FA]/60 pl-4 py-1 italic text-[#C4C7C5]"
            >
              <InlineRenderer text={block.text} />
            </blockquote>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={index}
              className="my-4 overflow-x-auto rounded-2xl border border-white/10 bg-[#1E1F20]"
            >
              <table className="w-full text-left text-xs sm:text-[13px] border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-[#282A2C]">
                    {block.headers.map((header, idx) => (
                      <th
                        key={idx}
                        className="px-4 py-2.5 font-semibold text-[#F1F3F4] whitespace-nowrap"
                      >
                        <InlineRenderer text={header} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-white/[0.03]">
                      {block.headers.map((_, cIdx) => (
                        <td key={cIdx} className="px-4 py-2.5 text-[#E3E3E3] align-top">
                          <InlineRenderer text={row[cIdx] ?? ''} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === 'hr') {
          return <hr key={index} className="border-white/10 my-5" />;
        }

        return null;
      })}
    </div>
  );
}
