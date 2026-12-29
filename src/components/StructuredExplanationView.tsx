import React from 'react';

interface StructuredExplanationViewProps {
  text?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  highlightTerms?: string[];
  primaryAnswer?: string;
  muted?: boolean;
}

type Block =
  | { type: 'callout'; badge: string; body: string }
  | { type: 'diagnosis'; label: string; body: string }
  | { type: 'section'; label: string; body: string }
  | { type: 'numbered'; items: Array<{ num: string; text: string }> }
  | { type: 'bullet'; items: string[] }
  | { type: 'paragraph'; text: string };

const SECTION_HEADINGS_REGEX =
  /\b(Description|Microscopic(?: picture| features)?|Gross(?: picture| features)?|Key [Ff]eatures|Pathogenesis|Mechanism|Clinical(?: presentation| features)?|Differentials?|Differential diagnosis|Treatment|Management|Complications?|Pearl|Note|Summary)\s*(?:—|:|-)\s*/g;

const AR_SECTION_HEADINGS_REGEX =
  /(التشخيص|الوصف|السمات المجهرية|السمات العيانية|السمات الرئيسية|الآلية|العلاج|ملاحظة|التفريق التشخيصي)\s*:\s*/g;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseExplanationBlocks(raw: string, primaryAnswer?: string): Block[] {
  const cleaned = (raw || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const blocks: Block[] = [];
  let bottomCallout: { type: 'callout'; badge: string; body: string } | null = null;
  let working = cleaned;

  // 1. Extract leading OR trailing ★ HIGH-YIELD / ★ متوقع callout (always placed at the BOTTOM only!)
  const starMatch = working.match(/^★\s*([^:\n]+:)\s*([\s\S]*)$/);
  if (starMatch) {
    const badge = starMatch[1].replace(/:$/, '').trim();
    const rest = starMatch[2].trim();
    const splitIdx = rest.search(
      /\n|\b(?:Description|Microscopic|Gross|Key [Ff]eatures|Diagnosis|Pathogenesis|Clinical)\s*(?:—|:)|(?:^|\s)1\.\s+/
    );
    if (splitIdx > 0) {
      bottomCallout = {
        type: 'callout',
        badge,
        body: rest.slice(0, splitIdx).trim()
      };
      working = rest.slice(splitIdx).trim();
    } else if (splitIdx === 0) {
      bottomCallout = { type: 'callout', badge, body: '' };
      working = rest;
    } else {
      bottomCallout = { type: 'callout', badge, body: rest };
      working = '';
    }
  } else {
    const trailingStarMatch = working.match(/([\s\S]*?)\n+★\s*([^:\n]+:)\s*([\s\S]+)$/);
    if (trailingStarMatch) {
      working = trailingStarMatch[1].trim();
      bottomCallout = {
        type: 'callout',
        badge: trailingStarMatch[2].replace(/:$/, '').trim(),
        body: trailingStarMatch[3].trim()
      };
    }
  }

  if (!working) {
    if (bottomCallout) blocks.push(bottomCallout);
    return blocks;
  }

  // 2. Extract trailing Diagnosis: / التشخيص: block if present inline or on its own line
  let trailingDiag: { label: string; body: string } | null = null;
  const diagMatch = working.match(/([\s\S]*?)(?:\s+|\n|^)(Diagnosis|التشخيص)\s*:\s*([^\n]+)$/i);
  if (diagMatch && diagMatch[3].trim()) {
    working = diagMatch[1].trim();
    trailingDiag = {
      label: diagMatch[2].trim(),
      body: diagMatch[3].trim()
    };
  }

  // 3. Normalize explicit newlines and process chunks
  const rawLines = working
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of rawLines) {
    // Check if line contains inline numbered points like "1. ... 2. ... 3. ..."
    const hasInlineNumbered = /(?:^|[:—\s])1\.\s+/.test(line) && /\s2\.\s+/.test(line);
    if (hasInlineNumbered) {
      const firstNumIdx = line.search(/(?:^|[:—\s])1\.\s+/);
      const prefix = line.slice(0, firstNumIdx).trim();
      const listPart = line.slice(firstNumIdx).trim();

      if (prefix) {
        pushHeadingOrParagraph(blocks, prefix);
      }

      const items: Array<{ num: string; text: string }> = [];
      const itemRegex = /(?:^|\s)(\d{1,2})\.\s+([\s\S]*?)(?=(?:\s+\d{1,2}\.\s+)|$)/g;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(listPart)) !== null) {
        const text = m[2].trim();
        if (text) {
          items.push({ num: m[1], text });
        }
      }
      if (items.length > 0) {
        blocks.push({ type: 'numbered', items });
        continue;
      }
    }

    // Check bullet line
    if (/^(?:[•●▪▸‣\-*])\s+/.test(line)) {
      const text = line.replace(/^(?:[•●▪▸‣\-*])\s+/, '').trim();
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'bullet') {
        last.items.push(text);
      } else {
        blocks.push({ type: 'bullet', items: [text] });
      }
      continue;
    }

    // Check single numbered line (multi-line numbered list)
    const singleNum = line.match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (singleNum) {
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'numbered') {
        last.items.push({ num: singleNum[1], text: singleNum[2].trim() });
      } else {
        blocks.push({
          type: 'numbered',
          items: [{ num: singleNum[1], text: singleNum[2].trim() }]
        });
      }
      continue;
    }

    pushHeadingOrParagraph(blocks, line);
  }

  if (trailingDiag) {
    const normPrimary = (primaryAnswer || '').trim().toLowerCase();
    const normDiag = trailingDiag.body.trim().toLowerCase();
    if (!normPrimary || normDiag !== normPrimary) {
      blocks.push({
        type: 'diagnosis',
        label: trailingDiag.label,
        body: trailingDiag.body
      });
    }
  }

  if (bottomCallout) {
    blocks.push(bottomCallout);
  }

  return blocks;
}

function pushHeadingOrParagraph(blocks: Block[], text: string) {
  const clean = text.trim();
  if (!clean) return;

  SECTION_HEADINGS_REGEX.lastIndex = 0;
  const enMatch = SECTION_HEADINGS_REGEX.exec(clean);
  if (enMatch && enMatch.index === 0) {
    const label = enMatch[1].trim();
    const body = clean.slice(enMatch[0].length).trim();
    blocks.push({ type: 'section', label, body });
    return;
  }

  AR_SECTION_HEADINGS_REGEX.lastIndex = 0;
  const arMatch = AR_SECTION_HEADINGS_REGEX.exec(clean);
  if (arMatch && arMatch.index === 0) {
    const label = arMatch[1].trim();
    const body = clean.slice(arMatch[0].length).trim();
    blocks.push({ type: 'section', label, body });
    return;
  }

  blocks.push({ type: 'paragraph', text: clean });
}

function renderHighlightedInline(text: string, highlightTerms: string[]): React.ReactNode {
  if (!text) return null;

  const cleanTerms = Array.from(
    new Set(
      (highlightTerms || [])
        .map((t) => (t || '').trim())
        .filter((t) => t.length >= 4 && t.length <= 80)
    )
  ).sort((a, b) => b.length - a.length);

  const parts: string[] = ['(\\*\\*[^*]+\\*\\*)', '(\\([^()]{3,60}\\))'];
  if (cleanTerms.length > 0) {
    const termPatterns = cleanTerms.map((t) => {
      const escaped = escapeRegex(t);
      return /^[A-Za-z0-9]/.test(t) && /[A-Za-z0-9]$/.test(t) ? `\\b${escaped}\\b` : escaped;
    });
    parts.push(`(${termPatterns.join('|')})`);
  }

  const combined = new RegExp(parts.join('|'), 'gi');
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = combined.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const full = match[0];
    if (full.startsWith('**') && full.endsWith('**')) {
      nodes.push(
        <strong
          key={`b-${keyIdx++}`}
          className="font-extrabold text-emerald-700 dark:text-emerald-300"
        >
          {full.slice(2, -2)}
        </strong>
      );
    } else if (full.startsWith('(') && full.endsWith(')')) {
      nodes.push(
        <span
          key={`p-${keyIdx++}`}
          className="font-bold text-amber-700 dark:text-amber-300"
        >
          {full}
        </span>
      );
    } else {
      nodes.push(
        <span
          key={`k-${keyIdx++}`}
          className="font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 px-1 py-0.5 rounded"
        >
          {full}
        </span>
      );
    }
    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export const StructuredExplanationView: React.FC<StructuredExplanationViewProps> = ({
  text,
  dir = 'auto',
  highlightTerms = [],
  primaryAnswer,
  muted = false
}) => {
  const blocks = parseExplanationBlocks(text || '', primaryAnswer);
  if (blocks.length === 0) return null;

  return (
    <div
      dir={dir}
      className={`space-y-2 text-xs leading-relaxed ${
        muted ? 'text-slate-700 dark:text-slate-300' : 'text-slate-800 dark:text-slate-200'
      }`}
    >
      {blocks.map((block, idx) => {
        if (block.type === 'callout') {
          return (
            <div
              key={idx}
              className="rounded-xl px-2.5 py-2 bg-amber-500/10 border border-amber-500/30 space-y-1"
            >
              <div className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                <span>★</span>
                <span>{block.badge}</span>
              </div>
              {block.body && (
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                  {renderHighlightedInline(block.body, highlightTerms)}
                </p>
              )}
            </div>
          );
        }

        if (block.type === 'diagnosis') {
          return (
            <div
              key={idx}
              className="rounded-xl px-2.5 py-1.5 bg-emerald-500/10 border border-emerald-500/30 flex items-baseline gap-1.5 flex-wrap"
            >
              <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide shrink-0">
                {block.label}:
              </span>
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {block.body}
              </span>
            </div>
          );
        }

        if (block.type === 'section') {
          return (
            <div key={idx} className="space-y-0.5">
              <span className="inline-block text-[11px] font-extrabold text-sky-700 dark:text-sky-300 me-1.5">
                {block.label}:
              </span>
              <span>{renderHighlightedInline(block.body, highlightTerms)}</span>
            </div>
          );
        }

        if (block.type === 'numbered') {
          return (
            <ol key={idx} className="space-y-1.5 ps-0.5">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 w-5 h-5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                    {item.num}
                  </span>
                  <span className="flex-1 font-medium text-slate-800 dark:text-slate-100">
                    {renderHighlightedInline(item.text, highlightTerms)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'bullet') {
          return (
            <ul key={idx} className="space-y-1.5 ps-0.5">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="flex-1 font-medium text-slate-800 dark:text-slate-100">
                    {renderHighlightedInline(item, highlightTerms)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={idx} className="leading-relaxed">
            {renderHighlightedInline(block.text, highlightTerms)}
          </p>
        );
      })}
    </div>
  );
};
