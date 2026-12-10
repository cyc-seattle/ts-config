import { describe, expect, it } from "vitest";
import { checkLine, inScope, parseAllowList, parseDiff } from "../src/check-public-data.js";

// The values that must fail are listed in .public-data-allow, so this file passes its own check.
const REAL_LOOKING_UUID = "12345678-9abc-4def-8123-456789abcdef";
const REAL_LOOKING_EMAIL = "sailor.one@sailing.org";

const reasons = (text: string, allowed = new Set<string>(), path = "test/people.test.ts") =>
  checkLine({ path, line: 1, text }, allowed).map((finding) => finding.reason);

describe("inScope", () => {
  it.each([
    "test/people.test.ts",
    "packages/a/test/helpers.ts",
    "stacks/backend/migrations/cyc0001-x.cjs",
    "src/mocks/plans.ts",
    "src/components/plans/reports/fixtures.ts",
    "src/components/Button.stories.tsx",
    "src/people.spec.ts",
    "features/registration.feature",
  ])("checks %s", (path) => {
    expect(inScope(path)).toBe(true);
  });

  it.each(["src/config.ts", "docs/backend.md", "README.md", "schemas/website.yaml"])("skips %s", (path) => {
    expect(inScope(path)).toBe(false);
  });
});

describe("checkLine", () => {
  it("passes made-up values", () => {
    expect(
      reasons(
        'const id = "00000000-0000-4000-8000-000000000001"; call("(206) 555-0123", "+12065550199", "206.555.0100");' +
          ' mail("sailor@example.com", "coach@pods.example.org", "a@work.example", "b@x.test");',
      ),
    ).toEqual([]);
  });

  it("fails a uuid, a phone number and an email that aren't made up", () => {
    expect(reasons(`"${REAL_LOOKING_UUID}"`)).toEqual(["a uuid that isn't 00000000-0000-…"]);
    for (const phone of ["(206) 123-4567", "206-123-4567", "206.123.4567", "+12061234567"]) {
      expect(reasons(`"${phone}"`)).toEqual(["a phone number that isn't 555-01xx"]);
    }
    expect(reasons(`"${REAL_LOOKING_EMAIL}"`)).toEqual(["an email that isn't at example.com or a .test domain"]);
  });

  it("passes what the allow-list names: a uuid, an email, a whole domain, or a phone number in any format", () => {
    const allowed = parseAllowList(
      [`${REAL_LOOKING_UUID.toUpperCase()} # a config id`, "@sailing.org", "", "# a comment", "206-123-4567"].join(
        "\n",
      ),
    );
    expect(reasons(`"${REAL_LOOKING_UUID}"`, allowed)).toEqual([]);
    expect(reasons(`"${REAL_LOOKING_EMAIL}" "staff@lists.sailing.org"`, allowed)).toEqual([]);
    expect(reasons('"+12061234567" "(206) 123-4567"', allowed)).toEqual([]);
    expect(reasons('"other@sailing.com"', allowed)).toHaveLength(1);
  });

  it("doesn't read a uuid's digits as a phone number, or a package scope as an email", () => {
    expect(reasons('"00000000-0000-4000-8000-206123456789" from "@cyc-seattle/ts-config"')).toEqual([]);
  });

  it("checks nothing outside tests, fixtures, mocks, stories, features and migrations", () => {
    expect(reasons(`"${REAL_LOOKING_UUID}"`, new Set(), "src/config.ts")).toEqual([]);
  });
});

describe("parseDiff", () => {
  it("returns each added line with its file and line number, and skips deletions", () => {
    const diff = [
      "diff --git test/a.test.ts test/a.test.ts",
      "--- test/a.test.ts",
      "+++ test/a.test.ts",
      "@@ -3,0 +4,2 @@ describe",
      "+one",
      "+two",
      "@@ -9 +11 @@",
      "-old",
      "+new",
      "diff --git test/gone.ts test/gone.ts",
      "--- test/gone.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-gone",
    ].join("\n");
    expect(parseDiff(diff)).toEqual([
      { path: "test/a.test.ts", line: 4, text: "one" },
      { path: "test/a.test.ts", line: 5, text: "two" },
      { path: "test/a.test.ts", line: 11, text: "new" },
    ]);
  });
});
