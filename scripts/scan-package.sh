#!/usr/bin/env bash
#
# Run n8n's official community-package scanner, the check the Creator Portal
# runs, with the Portal's bar: ANY error or warning fails.
#
#   ./scripts/scan-package.sh                            # the local package, before publishing
#   ./scripts/scan-package.sh n8n-nodes-fiwano@1.2.3     # a published version
#   ./scripts/scan-package.sh --wait n8n-nodes-fiwano@1.2.3
#                                  # right after `npm publish`: wait until npm serves it
#
# Local scan: the scanner lints the sources and the files `npm pack` would ship,
# with its own rules and inline eslint-disable ignored. Build first (verify.sh
# does). Provenance and the attested GitHub source exist only after publishing,
# so a local scan skips those two checks; the published scan runs all of them.
#
# Why warnings fail: the scanner exits 0 on warnings ("warnings never fail a
# scan"), but the Portal review still rejects a package that has them. So this
# reads the JSON result instead of trusting the exit code.
#
# The scanner version is always the latest on npm: that is what the Portal uses.
set -euo pipefail
cd "$(dirname "$0")/.."

WAIT=0
if [[ "${1:-}" == "--wait" ]]; then WAIT=1; shift; fi
TARGET="${1:-.}"

scanner=$(npm view @n8n/scan-community-package@latest version 2>/dev/null | tr -d '[:space:]' || true)
[[ -n "$scanner" ]] || { echo "   cannot read the latest scanner version from npm (network required)"; exit 1; }

if [[ $WAIT -eq 1 ]]; then
  # npm lists a new version before its tarball is downloadable (minutes, not
  # seconds). Scanning in that window fails the provenance check with "No package
  # metadata found", which looks like a real failure — so wait for the tarball.
  for _ in $(seq 1 60); do
    tarball=$(npm view "$TARGET" dist.tarball --prefer-online 2>/dev/null | tr -d '[:space:]' || true)
    if [[ -n "$tarball" ]] && curl -sfI -o /dev/null "$tarball"; then break; fi
    sleep 15
  done
  [[ -n "${tarball:-}" ]] && curl -sfI -o /dev/null "$tarball" \
    || { echo "   $TARGET is still not downloadable from npm after 15 minutes"; exit 1; }
fi

result=$(mktemp)
trap 'rm -f "$result"' EXIT
echo "   @n8n/scan-community-package@$scanner → $TARGET"
set +e
npx --yes "@n8n/scan-community-package@$scanner" "$TARGET" --output "$result" 2>&1 | grep -v '^npm warn' | sed 's/^/   /'
rc=${PIPESTATUS[0]}
set -e

# Exit codes: 0 passed (warnings possible), 1 the scan could not complete (says
# nothing about the package), 2 the package failed a check.
LOCAL=$([[ "$TARGET" == "." ]] && echo 1 || echo 0) RC=$rc node - "$result" <<'EOF'
const fs = require('fs');
const file = process.argv[2];
const rc = Number(process.env.RC);
let r = null;
try { r = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* no result written */ }
if (!r) {
  console.log(`   no scan result (exit ${rc}) — the scan did not complete; this says nothing about the package, re-run`);
  process.exit(1);
}
const problems = [];
if (rc !== 0 || r.status !== 'passed') problems.push(`status ${r.status} (exit ${rc})${r.message ? ': ' + r.message : ''}`);
for (const f of r.findings ?? []) problems.push(`error   ${f.origin} ${f.file}:${f.line} ${f.rule} — ${f.message}`);
for (const w of r.warnings ?? []) problems.push(`warning ${w.origin} ${w.file}:${w.line} ${w.rule} — ${w.message}`);
// A pass covers only the checks that ran. Local: exactly provenance + source are
// skipped (they need a published package). Published: nothing may be skipped.
const skipped = [...(r.skippedChecks ?? [])].sort().join(',');
const expected = process.env.LOCAL === '1' ? 'provenance,source' : '';
if (skipped !== expected) problems.push(`skipped checks [${skipped}], expected [${expected}]`);
if (problems.length) {
  console.log(`   ${problems.length} problem(s) — the Creator Portal would reject this:`);
  for (const p of problems) console.log('     ' + p);
  process.exit(1);
}
console.log(`   ${r.package}@${r.version}: passed, 0 errors, 0 warnings` + (skipped ? ` (skipped until published: ${skipped})` : ''));
EOF
