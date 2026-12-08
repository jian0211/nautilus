"""Unit tests for Nautilus-specific risk scoring in .github/pr-review-lite/review.py."""
import importlib.util
from pathlib import Path
import unittest

REVIEW_PATH = Path(__file__).resolve().parent / "review.py"
SPEC = importlib.util.spec_from_file_location("pr_review_lite", REVIEW_PATH)
review = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(review)


def make_file(filename: str, additions: int = 5, deletions: int = 2) -> dict:
    patch_lines = ["@@ -1,2 +1,5 @@"] + ["-old"] * deletions + ["+new"] * additions
    return {
        "filename": filename,
        "additions": additions,
        "deletions": deletions,
        "patch": "\n".join(patch_lines),
        "binary": False,
    }


class NautilusRiskScoringTests(unittest.TestCase):
    def test_docs_and_examples_score_low(self):
        result = review.score([make_file("docs/product/VISION.md")])
        self.assertEqual(result["grade"], "low")
        self.assertEqual(result["score"], 8)

    def test_non_domain_agent_tool_scores_medium(self):
        result = review.score([make_file("src/agents/goal_explorer/tools/card_storage.ts")])
        self.assertEqual(result["grade"], "medium")
        self.assertEqual(result["score"], 32)

    def test_nautilus_sensitive_paths_always_score_high(self):
        sensitive_paths = [
            "src/agents/goal_explorer/domain/state.ts",
            ".agents/rules/design_gate_rules.md",
            ".agents/hooks.json",
            ".github/workflows/pr-review-lite.yml",
            ".github/pr-review-lite/review.py",
            ".githooks/pre-commit",
            "guardrails/commit_guard.ts",
            "REVIEW.md",
            "AGENTS.md",
            "biome.json",
            "package.json",
            "tsconfig.json",
        ]
        for path in sensitive_paths:
            with self.subTest(path=path):
                result = review.score([make_file(path)])
                self.assertEqual(result["grade"], "high", f"{path} should score HIGH")
                self.assertGreaterEqual(result["score"], 72)

    def test_merge_allowed_blocks_red_and_allows_green_or_orange_with_ci(self):
        self.assertTrue(review.merge_allowed("green", "passed"))
        self.assertTrue(review.merge_allowed("orange", "passed"))
        self.assertFalse(review.merge_allowed("red", "passed"))
        self.assertFalse(review.merge_allowed("green", "failed"))
        self.assertFalse(review.merge_allowed("green", "pending"))


if __name__ == "__main__":
    unittest.main()
