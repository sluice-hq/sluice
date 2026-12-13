// Filtering for the command palette. Every word typed must match the label or a keyword; results are ordered by how
// early the match is, then by their original order, so an empty query keeps the list as written.
export interface Searchable {
  label: string;
  keywords?: readonly string[];
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function words(text: string): string[] {
  return normalize(text).split(/[^a-z0-9]+/).filter(Boolean);
}

// Lower is better. null means the word matches nothing.
function scoreWord(token: string, label: string, keywords: readonly string[]): number | null {
  const normalizedLabel = normalize(label);
  if (normalizedLabel.startsWith(token)) return 0;
  if (words(label).some((word) => word.startsWith(token))) return 1;
  if (normalizedLabel.includes(token)) return 2;
  if (keywords.some((keyword) => words(keyword).some((word) => word.startsWith(token)))) return 3;
  if (keywords.some((keyword) => normalize(keyword).includes(token))) return 4;
  return null;
}

export function filterCommands<T extends Searchable>(items: readonly T[], query: string): T[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...items];

  const scored: Array<{ item: T; score: number; index: number }> = [];
  items.forEach((item, index) => {
    let total = 0;
    for (const token of tokens) {
      const score = scoreWord(token, item.label, item.keywords ?? []);
      if (score === null) return;
      total += score;
    }
    scored.push({ item, score: total, index });
  });
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map((entry) => entry.item);
}
