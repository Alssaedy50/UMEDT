/**
 * Sanitizes imported or user-provided SVG markup before rendering via
 * dangerouslySetInnerHTML so embedded scripts, event handlers, or unsafe URIs
 * cannot execute inside Android WebView or browser contexts.
 */
export function sanitizeSvgHtml(rawSvg: string | undefined | null): string {
  if (!rawSvg || typeof rawSvg !== 'string') {
    return '';
  }

  let cleaned = rawSvg;

  // Strip dangerous container elements and their inner payloads
  cleaned = cleaned.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*script\b[^>]*\/?>/gi, '');
  cleaned = cleaned.replace(/<\s*foreignObject\b[^>]*>[\s\S]*?<\s*\/\s*foreignObject\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*iframe\b[^>]*>[\s\S]*?<\s*\/\s*iframe\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*object\b[^>]*>[\s\S]*?<\s*\/\s*object\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*embed\b[^>]*\/?>/gi, '');

  // Strip inline DOM event handler attributes (onload=, onclick=, onerror=, etc.)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript:, vbscript:, and data:text/html URIs in href / xlink:href / src
  cleaned = cleaned.replace(
    /(\b(?:xlink:href|href|src)\s*=\s*["'])\s*(?:javascript:|vbscript:|data\s*:\s*text\/html)[^"']*(["'])/gi,
    '$1#$2'
  );

  return cleaned;
}
