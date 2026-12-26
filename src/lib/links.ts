/**
 * Links an Aufgaben und Notizen.
 * Wird auch vom KI-Connector verwendet (keine Browser-Abhängigkeiten).
 */

export interface Link {
  url: string;
  /** eigener Name; sonst wird er aus der Adresse abgeleitet */
  label?: string | null;
}

const URL_PATTERN = /https?:\/\/[^\s<>"]+/gi;

/** Satzzeichen und nicht geöffnete Klammern am Ende gehören nicht zur Adresse. */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url.at(-1) ?? "";
    const unbalanced = last === ")" && url.split(")").length > url.split("(").length;
    if (!unbalanced && !/[.,;:!?'“”»\]]/.test(last)) return url;
    url = url.slice(0, -1);
  }
}

/** Prüft und vervollständigt eine Adresse („example.ch“ → „https://example.ch/“). Nur http(s). */
export function normalizeUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+:\d+(\/|$)/.test(text);
  try {
    const url = new URL(hasScheme ? text : `https://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return hasScheme || url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function mergeLinks(...lists: (Link[] | null | undefined)[]): Link[] {
  const out = new Map<string, Link>();
  for (const link of lists.flatMap((l) => l ?? [])) if (!out.has(link.url)) out.set(link.url, link);
  return [...out.values()];
}

/** Adressen in einem Text. */
export function linksIn(text: string): Link[] {
  const urls = (text.match(URL_PATTERN) ?? []).map((u) => normalizeUrl(trimUrl(u)));
  return mergeLinks(urls.filter((u): u is string => u !== null).map((url) => ({ url })));
}

/** Trennt Adressen aus einem Aufgabentitel: „Lager (https://…)“ → „Lager“ + Link. */
export function splitLinks(title: string): { text: string; links: Link[] } {
  const links = linksIn(title);
  if (links.length === 0) return { text: title.trim(), links };
  const text = title
    .replace(URL_PATTERN, (raw) => raw.slice(trimUrl(raw).length))
    .replace(/\(\s*\)|\[\s*\]|<\s*>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/[\s:–-]+$/, "")
    .trim();
  return { text: text || linkLabel(links[0]), links };
}

const KNOWN: [RegExp, string, string][] = [
  [/^docs\.google\.com\/spreadsheets/, "Google Sheets", "📊"],
  [/^docs\.google\.com\/document/, "Google Docs", "📄"],
  [/^docs\.google\.com\/presentation/, "Google Slides", "📽️"],
  [/^docs\.google\.com\/forms/, "Google Forms", "📋"],
  [/^drive\.google\.com/, "Google Drive", "📂"],
  [/^(www\.)?github\.com/, "GitHub", "💻"],
  [/^((www|m)\.)?youtube\.com|^youtu\.be/, "YouTube", "▶️"],
  [/^(www\.)?google\.[a-z.]+\/maps|^maps\./, "Karte", "📍"],
  [/^[^/]*\.sharepoint\.com/, "SharePoint", "📂"],
  [/^[^/]*\.odoo\.(com|sh)/, "Odoo", "🟣"],
];

function known(url: string) {
  const bare = url.replace(/^https?:\/\//i, "");
  return KNOWN.find(([pattern]) => pattern.test(bare));
}

export function linkLabel(link: Link): string {
  if (link.label?.trim()) return link.label.trim();
  const match = known(link.url);
  if (match) return match[1];
  try {
    return new URL(link.url).hostname.replace(/^www\./, "");
  } catch {
    return link.url;
  }
}

export const linkEmoji = (link: Link): string => known(link.url)?.[2] ?? "🔗";
