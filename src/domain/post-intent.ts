import { normalizeText, type Taxonomy } from "./taxonomy.js";

export interface PostIntent {
  category: string;
  expectedSubjects: string[];
}

interface AliasEntry {
  normalizedAlias: string;
  slug: string;
}

export function derivePostIntent(
  post: { title: string; body: string; category: string },
  taxonomy: Taxonomy
): PostIntent {
  const haystack = normalizeText(`${post.title} ${post.body}`);
  const paddedHaystack = ` ${haystack} `;

  const aliasEntries: AliasEntry[] = [];
  for (const subject of taxonomy.subjects) {
    for (const rawAlias of [subject.label, ...subject.aliases]) {
      const normalizedAlias = normalizeText(rawAlias);
      if (normalizedAlias) {
        aliasEntries.push({ normalizedAlias, slug: subject.slug });
      }
    }
  }

  // Longest alias first so multi-word aliases like "red fox" match before "fox".
  aliasEntries.sort((a, b) => b.normalizedAlias.length - a.normalizedAlias.length);

  const matchedRanges: Array<[number, number]> = [];
  const expected = new Set<string>();

  for (const entry of aliasEntries) {
    const token = ` ${entry.normalizedAlias} `;
    let searchFrom = 0;
    while (searchFrom < paddedHaystack.length) {
      const idx = paddedHaystack.indexOf(token, searchFrom);
      if (idx === -1) {
        break;
      }
      const start = idx;
      const end = idx + token.length;
      const overlaps = matchedRanges.some(([rs, re]) => start < re && end > rs);
      if (!overlaps) {
        matchedRanges.push([start, end]);
        expected.add(entry.slug);
      }
      searchFrom = idx + 1;
    }
  }

  return {
    category: post.category.trim().toLowerCase(),
    expectedSubjects: [...expected]
  };
}
