import { checkDocs } from "./checks/docs.ts";
import { entries, walk } from "./checks/files.ts";
import { checkSource } from "./checks/source.ts";

for (const directory of ["src", "test", "scripts"]) {
  walk(directory, checkSource);
}

for (const entry of entries(".")) {
  if (entry.isFile()) checkSource(entry.name);
}

checkDocs();
