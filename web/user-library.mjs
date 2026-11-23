import { blank, validate, uid } from "./model.mjs";

export const emptyLibrary = () => ({ roots: [], defs: [] });

export function definitionsFor(defs, roots) {
  const available = new Map(defs.map((d) => [d.id, d]));
  const found = new Map();
  function visit(id) {
    if (found.has(id)) return;
    const d = available.get(id);
    if (!d) throw Error("用户库缺少引用的模块定义。");
    found.set(id, d);
    for (const n of d.body?.nodes ?? []) visit(n.def);
  }
  roots.forEach(visit);
  return [...found.values()];
}

export function withDefinitions(defs, overrides) {
  return [...new Map([...defs, ...overrides].map((d) => [d.id, d])).values()];
}

export function librarySnapshot(roots, defs) {
  const used = definitionsFor(defs, roots);
  validate({ ...blank(), defs: used });
  return { roots: [...new Set(roots)], defs: structuredClone(used) };
}

export function importDefinition(project, lib, id) {
  project.defs = withDefinitions(
    project.defs,
    structuredClone(definitionsFor(lib.defs, [id])),
  );
}

// Imported files stay self-contained. Keep their original wiring if a newer
// library interface is incompatible, giving the embedded definitions fresh IDs.
export function reconcile(project, lib) {
  const managed = new Set(lib.defs.map((d) => d.id));
  const ids = project.defs.filter((d) => managed.has(d.id)).map((d) => d.id);
  if (!ids.length) return true;
  const updated = withDefinitions(
    project.defs,
    structuredClone(definitionsFor(lib.defs, ids)),
  );
  try {
    validate({ ...project, defs: updated });
    project.defs = updated;
    return true;
  } catch {
    const copies = new Map(ids.map((id) => [id, uid()]));
    for (const d of project.defs) d.id = copies.get(d.id) ?? d.id;
    for (const g of [
      project.root,
      ...project.defs.map((d) => d.body).filter(Boolean),
    ])
      for (const n of g.nodes) n.def = copies.get(n.def) ?? n.def;
    validate(project);
    return false;
  }
}
