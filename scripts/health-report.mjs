import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const tmpReportPath = path.join(rootDir, ".vitest-report.json");
const outPath = path.join(rootDir, "docs", "evidence", "automation-report.md");

let exitCode = 0;
try {
  execSync(`npx vitest run --reporter=json --outputFile="${tmpReportPath}"`, {
    cwd: rootDir,
    stdio: "pipe",
  });
} catch {
  exitCode = 1;
}

if (!fs.existsSync(tmpReportPath)) {
  console.error("Failed to generate Vitest JSON report.");
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(tmpReportPath, "utf8"));
fs.unlinkSync(tmpReportPath);

const totalTests = report.numTotalTests ?? 0;
const passedTests = report.numPassedTests ?? 0;
const failedTests = report.numFailedTests ?? 0;
const passRate =
  totalTests > 0 ? ((passedTests / totalTests) * 100).toFixed(1) : "0.0";

const suites = (report.testResults ?? []).map((suite) => {
  const relName = path.relative(rootDir, suite.name).replace(/\\/g, "/");
  const passed = (suite.assertionResults ?? []).filter(
    (a) => a.status === "passed",
  ).length;
  const total = (suite.assertionResults ?? []).length;
  const statusIcon = suite.status === "passed" ? "✅" : "❌";
  return `| \`${relName}\` | ${statusIcon} ${suite.status} | ${passed}/${total} |`;
});

const generatedAt = new Date().toISOString();
const markdown = [
  "# SlipSplit — Automated Health & Regression Report",
  "",
  `- **Generated At:** \`${generatedAt}\``,
  `- **Node Version:** \`${process.version}\``,
  `- **Overall Result:** ${failedTests === 0 ? "✅ PASS" : "❌ FAIL"} (${passedTests}/${totalTests} tests, ${passRate}%)`,
  "",
  "## Suite Breakdown",
  "",
  "| Test Suite | Status | Passed |",
  "| :--- | :---: | :---: |",
  ...suites,
  "",
  "> Generated automatically by `npm run automate:report` (`.github/workflows/automate.yml`).",
  "",
].join("\n");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, markdown, "utf8");

console.log(
  `Automation health report written to docs/evidence/automation-report.md (${passedTests}/${totalTests} passed, ${passRate}%).`,
);
process.exit(exitCode);
