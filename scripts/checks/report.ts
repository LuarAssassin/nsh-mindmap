import process from "node:process";

export function report(
  file: string,
  source: string,
  offset: number,
  message: string,
): void {
  const prefix = source.slice(0, Math.max(0, offset));
  const lines = prefix.split("\n");
  const line = lines.length;
  const column = (lines.at(-1)?.length ?? 0) + 1;
  console.error(`${file}:${line}:${column} ${message}`);
  process.exitCode = 1;
}
