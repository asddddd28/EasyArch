import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [repo, file, option, output, ...rest] = process.argv.slice(2);
if (!repo || !file || rest.length || (option !== undefined && (option !== "--netlist" || !output))) {
  console.error("Usage: node inspect-project.mjs <EasyArch repo> <project.json> [--netlist <output.json>]");
  process.exit(2);
}

function summarize(implementation) {
  return {
    instances: implementation.instances.length,
    bitNetworks: implementation.nets.length,
    unresolved: implementation.unresolved,
  };
}

try {
  const model = pathToFileURL(resolve(repo, "web", "model.mjs"));
  const { netlist } = await import(model.href);
  const project = JSON.parse(await readFile(file, "utf8"));
  const result = netlist(project); // Also validates and migrates the project in memory.
  const summary = {
    name: result.name,
    top: summarize(result.top),
    definitions: result.definitions.map(({ id, name, implementation }) => {
      const kind = !implementation ? "blackbox" : implementation.language ?? "diagram";
      return {
        id,
        name,
        implementation: kind,
        ...(kind === "diagram" ? summarize(implementation) : {}),
      };
    }),
  };
  if (output) {
    await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  }
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
