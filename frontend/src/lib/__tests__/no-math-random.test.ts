import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const SRC_ROOT = join(process.cwd(), "src");

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "__tests__") continue;
      collectSourceFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      acc.push(full);
    }
  }
  return acc;
}

describe("identifier generation", () => {
  it("does not use Math.random anywhere in production source", () => {
    const offenders = collectSourceFiles(SRC_ROOT).filter((file) =>
      readFileSync(file, "utf-8").includes("Math.random("),
    );
    expect(offenders).toEqual([]);
  });
});
