import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { summarizeEval, type EvalPost, type EvalPostResult, type EvalSummary } from "../src/domain/eval.js";

export async function runEvalAgainstBaseUrl(
  baseUrl: string,
  evalPosts: EvalPost[],
  tenantId = "default"
): Promise<EvalSummary> {
  const results: EvalPostResult[] = [];
  const headers = { "X-Tenant-Id": tenantId };

  for (const post of evalPosts) {
    const listRes = await fetch(`${baseUrl}/api/posts?slug=${encodeURIComponent(post.slug)}`, { headers });
    if (!listRes.ok) {
      throw new Error(`Failed to fetch post ${post.slug}: HTTP ${listRes.status}`);
    }
    const listData = (await listRes.json()) as { items: Array<{ id: string; slug: string }> };
    const found = listData.items[0];
    if (!found) {
      throw new Error(`Eval post ${post.slug} not found. Run npm run seed first.`);
    }

    const matchRes = await fetch(`${baseUrl}/api/posts/${found.id}/images`, { headers });
    if (!matchRes.ok) {
      throw new Error(`Failed to match images for ${post.slug}: HTTP ${matchRes.status}`);
    }
    const matchData = (await matchRes.json()) as {
      outcome: "matched" | "no_confident_match";
      suggestions: Array<{
        image: { fileName: string; canonicalSubject: string | null };
      }>;
      noMatch?: { message: string };
    };

    const top = matchData.suggestions[0];
    results.push({
      slug: post.slug,
      expectedImageFile: post.expectedImageFile,
      expectedSubjectSlug: post.expectedSubjectSlug,
      outcome: matchData.outcome,
      topImageFile: top?.image.fileName ?? null,
      topSubjectSlug: top?.image.canonicalSubject ?? null,
      reasons: matchData.noMatch ? [matchData.noMatch.message] : []
    });
  }

  return summarizeEval(results);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseUrl = (process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
  const evalPath = resolve(process.cwd(), "eval/posts.json");
  const evalPosts = JSON.parse(readFileSync(evalPath, "utf8")) as EvalPost[];

  runEvalAgainstBaseUrl(baseUrl, evalPosts)
    .then((summary) => {
      mkdirSync(resolve(process.cwd(), "eval/results"), { recursive: true });
      writeFileSync(
        resolve(process.cwd(), "eval/results/latest.json"),
        `${JSON.stringify({ measuredAt: new Date().toISOString(), baseUrl, ...summary }, null, 2)}\n`,
        "utf8"
      );
      console.log(
        `Top-1 precision: ${(summary.top1Precision * 100).toFixed(1)}% (${summary.top1SubjectCorrect}/${summary.labeledTotal}) | Exact file: ${summary.top1ExactCorrect}/${summary.labeledTotal} | No-match accuracy: ${(summary.noMatchAccuracy * 100).toFixed(1)}% (${summary.noMatchCorrect}/${summary.noMatchTotal})`
      );
      for (const r of summary.results) {
        console.log(
          `- ${r.slug}: outcome=${r.outcome} expected=${r.expectedSubjectSlug ?? "NO_MATCH"} top=${r.topImageFile ?? "none"} (${r.topSubjectSlug ?? "-"})`
        );
      }
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
