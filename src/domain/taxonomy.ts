import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface TaxonomySubject {
  slug: string;
  label: string;
  category: string;
  aliases: string[];
}

export interface Taxonomy {
  categories: string[];
  subjects: TaxonomySubject[];
}

let cachedTaxonomy: Taxonomy | null = null;

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function loadTaxonomy(filePath = resolve(process.cwd(), "config/taxonomy.json")): Taxonomy {
  if (cachedTaxonomy && filePath === resolve(process.cwd(), "config/taxonomy.json")) {
    return cachedTaxonomy;
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Taxonomy;
  if (filePath === resolve(process.cwd(), "config/taxonomy.json")) {
    cachedTaxonomy = parsed;
  }
  return parsed;
}

export function resolveSubject(raw: string, taxonomy: Taxonomy): TaxonomySubject | null {
  const target = normalizeText(raw);
  if (!target) {
    return null;
  }
  for (const subject of taxonomy.subjects) {
    const candidates = [subject.slug, subject.label, ...subject.aliases];
    if (candidates.some((c) => normalizeText(c) === target)) {
      return subject;
    }
  }
  return null;
}

export function getSubjectBySlug(slug: string, taxonomy: Taxonomy): TaxonomySubject | null {
  return taxonomy.subjects.find((s) => s.slug === slug) ?? null;
}

export function describeSubjects(slugs: string[], taxonomy: Taxonomy): string {
  return slugs
    .map((slug) => getSubjectBySlug(slug, taxonomy)?.label ?? slug.replace(/_/g, " "))
    .join(" or ");
}
