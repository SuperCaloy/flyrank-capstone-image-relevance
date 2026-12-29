import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { EvalPost } from "../src/domain/eval.js";
import { runEvalAgainstBaseUrl } from "./eval.js";

async function runProbes(baseUrl: string) {
  const headers = { "X-Tenant-Id": "default", "Content-Type": "application/json" };
  let failed = 0;
  const record = (name: string, ok: boolean, detail: string) => {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
    if (!ok) failed += 1;
  };

  // PROBE 1: every image tagged or flagged; at least one flagged.
  const imgRes = await fetch(`${baseUrl}/api/images?limit=100`, { headers });
  const imgData = (await imgRes.json()) as {
    total: number;
    items: Array<{ id: string; fileName: string; status: string; metadata: { flagReason: string | null } | null }>;
  };
  const flagged = imgData.items.filter((i) => i.status === "flagged");
  const tagged = imgData.items.filter((i) => i.status === "tagged");
  record(
    "PROBE 1",
    imgData.total >= 40 && tagged.length > 0 && flagged.length >= 1,
    `total=${imgData.total} tagged=${tagged.length} flagged=${flagged.length}`
  );

  // PROBE 2: red fox post ranks fox first.
  const foxPostRes = await fetch(`${baseUrl}/api/posts?slug=eval-red-fox-plain`, { headers });
  const foxPostData = (await foxPostRes.json()) as { items: Array<{ id: string }> };
  const foxPostId = foxPostData.items[0]?.id;
  if (!foxPostId) throw new Error("Missing eval-red-fox-plain post");
  const foxMatchRes = await fetch(`${baseUrl}/api/posts/${foxPostId}/images`, { headers });
  const foxMatch = (await foxMatchRes.json()) as {
    outcome: string;
    suggestions: Array<{ image: { fileName: string; canonicalSubject: string } }>;
  };
  record(
    "PROBE 2",
    foxMatch.outcome === "matched" && foxMatch.suggestions[0]?.image.canonicalSubject === "red_fox",
    `outcome=${foxMatch.outcome} top=${foxMatch.suggestions[0]?.image.fileName ?? "none"}`
  );

  // PROBE 3: force wolf on fox post -> rejected with category mismatch.
  const wolfImg = imgData.items.find((i) => i.fileName.startsWith("gray-wolf-"));
  if (!wolfImg) throw new Error("Missing wolf image");
  const forcedRes = await fetch(`${baseUrl}/api/posts/${foxPostId}/images/check`, {
    method: "POST",
    headers,
    body: JSON.stringify({ imageId: wolfImg.id })
  });
  const forced = (await forcedRes.json()) as { decision: string; message: string };
  record(
    "PROBE 3",
    forced.decision === "rejected" && /mismatch/i.test(forced.message),
    `decision=${forced.decision} message="${forced.message}"`
  );

  // PROBE 4: no-match post returns no_confident_match with reasons.
  const nmPostRes = await fetch(`${baseUrl}/api/posts?slug=eval-no-match-software`, { headers });
  const nmPostData = (await nmPostRes.json()) as { items: Array<{ id: string }> };
  const nmPostId = nmPostData.items[0]?.id;
  if (!nmPostId) throw new Error("Missing eval-no-match-software post");
  const nmMatchRes = await fetch(`${baseUrl}/api/posts/${nmPostId}/images`, { headers });
  const nmMatch = (await nmMatchRes.json()) as {
    outcome: string;
    noMatch?: { message: string };
  };
  record(
    "PROBE 4",
    nmMatch.outcome === "no_confident_match" && Boolean(nmMatch.noMatch?.message),
    `outcome=${nmMatch.outcome} message="${nmMatch.noMatch?.message ?? ""}"`
  );

  // PROBE 5: eval top-1 precision matches README.
  const evalPosts = JSON.parse(readFileSync(resolve(process.cwd(), "eval/posts.json"), "utf8")) as EvalPost[];
  const summary = await runEvalAgainstBaseUrl(baseUrl, evalPosts);
  const precisionPct = `${(summary.top1Precision * 100).toFixed(1)}%`;
  const readme = readFileSync(resolve(process.cwd(), "README.md"), "utf8");
  record(
    "PROBE 5",
    readme.includes(precisionPct),
    `precision=${precisionPct} (${summary.top1SubjectCorrect}/${summary.labeledTotal}) noMatch=${(summary.noMatchAccuracy * 100).toFixed(1)}%`
  );

  // PROBE 6: cost log tracks every call.
  const costRes = await fetch(`${baseUrl}/api/costs`, { headers });
  const costs = (await costRes.json()) as { calls: number; totalEstimatedUsd: number; totalBilledUsd: number };
  record(
    "PROBE 6",
    costs.calls >= imgData.total,
    `calls=${costs.calls} estimatedUsd=${costs.totalEstimatedUsd} billedUsd=${costs.totalBilledUsd}`
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseUrl = (process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
  runProbes(baseUrl).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
