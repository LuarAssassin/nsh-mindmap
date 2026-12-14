import { join, resolve } from "node:path";
import process from "node:process";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const nshBin =
  process.env.NSH_BIN ??
  Bun.which("nsh") ??
  join(process.env.HOME ?? "", ".local", "bin", "nsh");

if (args.length === 0) {
  console.error("Usage: bun scripts/nsh-exec.ts <nsh-args...>");
  process.exit(1);
}

const child = Bun.spawn([nshBin, ...args], {
  cwd: root,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});

const onSigInt = () => child.kill("SIGINT");
const onSigTerm = () => child.kill("SIGTERM");
process.once("SIGINT", onSigInt);
process.once("SIGTERM", onSigTerm);

const exitCode = await child.exited;
process.off("SIGINT", onSigInt);
process.off("SIGTERM", onSigTerm);
process.exit(exitCode);
