#!/usr/bin/env node
// Fails on a uuid, phone number or email that isn't made up, in an added line of a test, fixture, mock, story,
// feature or migration. Prod data reached public repos that way (cyc-seattle/platform#509).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export interface AddedLine {
  path: string;
  line: number;
  text: string;
}

export interface Finding {
  path: string;
  line: number;
  reason: string;
}

export const ALLOW_FILE = ".public-data-allow";

// Test, fixture, mock, story, feature and migration files, the places prod values were copied into.
const SCOPE =
  /(^|\/)(test|tests|__tests__|fixtures|mocks|__mocks__|migrations|features)\/|\.(test|spec|stories)\.[cm]?[jt]sx?$|(^|\/)fixtures?\.[cm]?[jt]sx?$|\.feature$/;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SYNTHETIC_UUID = /^00000000-0000-/;

const PHONE = /\(\d{3}\) ?\d{3}-\d{4}\b|\b\d{3}[-.]\d{3}[-.]\d{4}\b|\+1\d{10}\b/g;

const EMAIL = /[a-z0-9._%+-]+@((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi;
// RFC 2606 names, which can never reach a real inbox.
const SYNTHETIC_DOMAIN = /(^|\.)example\.(com|net|org)$|\.(example|test|invalid|localhost)$/;

export function inScope(path: string): boolean {
  return SCOPE.test(path);
}

/** Reads `.public-data-allow`: one uuid, email, `@domain` or phone number per line, `#` starts a comment. */
export function parseAllowList(text: string): Set<string> {
  return new Set(
    text
      .split("\n")
      .map((line) => line.replace(/#.*/, "").trim().toLowerCase())
      .filter((line) => line !== "")
      .map((line) => (/^[\d\s()+.-]+$/.test(line) ? digits(line) : line)),
  );
}

function digits(phone: string): string {
  return phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}

// 555-0100 to 555-0199 are the numbers set aside for fiction.
function syntheticPhone(number: string): boolean {
  return number.slice(3, 8) === "55501";
}

function allowedEmail(email: string, domain: string, allowed: Set<string>): boolean {
  if (SYNTHETIC_DOMAIN.test(domain) || allowed.has(email)) return true;
  const labels = domain.split(".");
  return labels.some((_, i) => allowed.has(`@${labels.slice(i).join(".")}`));
}

/** The findings in one added line. A finding never holds the value, so a CI log doesn't copy it. */
export function checkLine({ path, line, text }: AddedLine, allowed: Set<string>): Finding[] {
  if (!inScope(path)) return [];
  const reasons: string[] = [];
  for (const [id] of text.matchAll(UUID)) {
    const uuid = id.toLowerCase();
    if (!SYNTHETIC_UUID.test(uuid) && !allowed.has(uuid)) reasons.push("a uuid that isn't 00000000-0000-…");
  }
  const rest = text.replace(UUID, " ");
  for (const [phone] of rest.matchAll(PHONE)) {
    const number = digits(phone);
    if (!syntheticPhone(number) && !allowed.has(number)) reasons.push("a phone number that isn't 555-01xx");
  }
  for (const [address, domain = ""] of rest.matchAll(EMAIL)) {
    if (!allowedEmail(address.toLowerCase(), domain.toLowerCase(), allowed)) {
      reasons.push("an email that isn't at example.com or a .test domain");
    }
  }
  return reasons.map((reason) => ({ path, line, reason }));
}

/** The added lines of a `git diff --no-prefix -U0`. */
export function parseDiff(diff: string): AddedLine[] {
  const added: AddedLine[] = [];
  let path: string | null = null;
  let line = 0;
  for (const text of diff.split("\n")) {
    if (text.startsWith("+++ ")) {
      path = text === "+++ /dev/null" ? null : text.slice(4);
    } else if (text.startsWith("@@")) {
      line = Number(/\+(\d+)/.exec(text)?.[1] ?? 0);
    } else if (text.startsWith("+") && path !== null) {
      added.push({ path, line, text: text.slice(1) });
      line += 1;
    }
  }
  return added;
}

function git(...args: string[]): string {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

const DIFF = ["diff", "--no-prefix", "--no-color", "--no-ext-diff", "--no-renames", "-U0"];

/** The diff to check, or null when there's nothing to compare against. */
function diffFor(args: string[]): string | null {
  if (args.includes("--staged")) return git(...DIFF, "--cached");
  const baseAt = args.indexOf("--base");
  if (baseAt !== -1) {
    const base = args[baseAt + 1];
    if (base === undefined) throw new Error("--base needs a ref");
    return git(...DIFF, git("merge-base", base, "HEAD").trim());
  }
  const pullRequestBase = process.env["GITHUB_BASE_REF"];
  if (pullRequestBase) {
    // A pull_request checkout is a shallow merge commit, so diff its tree against the base branch's tip.
    git("fetch", "--quiet", "--no-tags", "--depth=1", "origin", `refs/heads/${pullRequestBase}`);
    return git(...DIFF, "FETCH_HEAD", "HEAD");
  }
  if (process.env["GITHUB_ACTIONS"]) return null;
  return git(...DIFF, git("merge-base", "origin/main", "HEAD").trim());
}

export function main(args: string[]): number {
  const diff = diffFor(args);
  if (diff === null) {
    console.log("check-public-data: not a pull request, nothing to compare against.");
    return 0;
  }
  const allowed = existsSync(ALLOW_FILE) ? parseAllowList(readFileSync(ALLOW_FILE, "utf8")) : new Set<string>();
  const findings = parseDiff(diff).flatMap((line) => checkLine(line, allowed));
  for (const { path, line, reason } of findings) console.error(`${path}:${line}: ${reason}`);
  if (findings.length > 0) {
    console.error(
      `\n${findings.length} value(s) that may be real data. Replace each with a made-up one, or, if it's public on ` +
        `purpose (a config id, a role address), add it to ${ALLOW_FILE} with a comment saying why.`,
    );
    return 1;
  }
  return 0;
}

// Run as a bin, argv[1] is node_modules/.bin's symlink, so compare real paths.
const script = process.argv[1];
if (script !== undefined && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  process.exitCode = main(process.argv.slice(2));
}
