export interface EvalPost {
  slug: string;
  title: string;
  body: string;
  category: string;
  expectedImageFile: string | null;
  expectedSubjectSlug: string | null;
  notes?: string;
}

export interface EvalPostResult {
  slug: string;
  expectedImageFile: string | null;
  expectedSubjectSlug?: string | null;
  outcome: "matched" | "no_confident_match";
  topImageFile: string | null;
  topSubjectSlug?: string | null;
  reasons: string[];
}

export interface EvalSummary {
  labeledTotal: number;
  top1ExactCorrect: number;
  top1SubjectCorrect: number;
  top1Precision: number;
  noMatchTotal: number;
  noMatchCorrect: number;
  noMatchAccuracy: number;
  results: EvalPostResult[];
}

export function summarizeEval(results: EvalPostResult[]): EvalSummary {
  const labeled = results.filter((r) => r.expectedImageFile !== null);
  const noMatch = results.filter((r) => r.expectedImageFile === null);

  let top1ExactCorrect = 0;
  let top1SubjectCorrect = 0;
  for (const r of labeled) {
    if (r.outcome === "matched" && r.topImageFile === r.expectedImageFile) {
      top1ExactCorrect += 1;
    }
    if (
      r.outcome === "matched" &&
      (r.topImageFile === r.expectedImageFile ||
        (r.expectedSubjectSlug && r.topSubjectSlug === r.expectedSubjectSlug))
    ) {
      top1SubjectCorrect += 1;
    }
  }

  let noMatchCorrect = 0;
  for (const r of noMatch) {
    if (r.outcome === "no_confident_match" && r.reasons.length > 0) {
      noMatchCorrect += 1;
    }
  }

  return {
    labeledTotal: labeled.length,
    top1ExactCorrect,
    top1SubjectCorrect,
    top1Precision: labeled.length > 0 ? Math.round((top1SubjectCorrect / labeled.length) * 1000) / 1000 : 0,
    noMatchTotal: noMatch.length,
    noMatchCorrect,
    noMatchAccuracy: noMatch.length > 0 ? Math.round((noMatchCorrect / noMatch.length) * 1000) / 1000 : 0,
    results
  };
}

export interface CalibrationPoint {
  minSimilarity: number;
  minImageConfidence: number;
  top1Precision: number;
  noMatchAccuracy: number;
}

export function selectCalibrationPoint(points: CalibrationPoint[]): CalibrationPoint {
  if (points.length === 0) {
    throw new Error("Cannot select calibration point from empty list");
  }
  const sorted = [...points].sort((a, b) => {
    if (b.noMatchAccuracy !== a.noMatchAccuracy) {
      return b.noMatchAccuracy - a.noMatchAccuracy;
    }
    if (b.top1Precision !== a.top1Precision) {
      return b.top1Precision - a.top1Precision;
    }
    return b.minSimilarity - a.minSimilarity;
  });
  return sorted[0]!;
}
