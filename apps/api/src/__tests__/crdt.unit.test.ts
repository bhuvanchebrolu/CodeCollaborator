import { describe, it, expect } from "vitest";
import * as Y from "yjs";

describe("Yjs CRDT Convergence & Merging (Unit)", () => {
  it("converges identically when two clients insert concurrently at the same position", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const textA = docA.getText("codemirror");
    const textB = docB.getText("codemirror");

    // Seed shared base text
    textA.insert(0, "const x = ;");
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    expect(textB.toString()).toBe("const x = ;");

    // Both edit index 10 concurrently while offline from each other
    const updatesA: Uint8Array[] = [];
    const updatesB: Uint8Array[] = [];
    docA.on("update", (u) => updatesA.push(u));
    docB.on("update", (u) => updatesB.push(u));

    textA.insert(10, "42");
    textB.insert(10, "99");

    // Exchange updates in opposite orders
    for (const u of updatesB) Y.applyUpdate(docA, u);
    for (const u of updatesA) Y.applyUpdate(docB, u);

    // Strong eventual consistency: both documents converge to identical text containing both edits
    expect(textA.toString()).toBe(textB.toString());
    expect(textA.toString()).toContain("42");
    expect(textA.toString()).toContain("99");
    expect(textA.toString().startsWith("const x = ")).toBe(true);
    expect(textA.toString().endsWith(";")).toBe(true);
  });

  it("converges cleanly on concurrent edits at different positions across 3 clients", () => {
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();
    const doc3 = new Y.Doc();

    doc1.getText("codemirror").insert(0, "line1\nline2\nline3\n");
    const init = Y.encodeStateAsUpdate(doc1);
    Y.applyUpdate(doc2, init);
    Y.applyUpdate(doc3, init);

    const u1: Uint8Array[] = [];
    const u2: Uint8Array[] = [];
    const u3: Uint8Array[] = [];
    doc1.on("update", (u) => u1.push(u));
    doc2.on("update", (u) => u2.push(u));
    doc3.on("update", (u) => u3.push(u));

    // Client 1 edits line 1
    doc1.getText("codemirror").insert(5, " // edited by A");
    // Client 2 edits line 2
    doc2.getText("codemirror").insert(11, " // edited by B");
    // Client 3 appends line 4
    doc3.getText("codemirror").insert(18, "line4 // added by C\n");

    // Merge updates in arbitrary permutations
    const merged = Y.mergeUpdates([...u1, ...u2, ...u3]);
    Y.applyUpdate(doc1, merged);
    Y.applyUpdate(doc2, merged);
    Y.applyUpdate(doc3, merged);

    const expected = "line1 // edited by A\nline2 // edited by B\nline3\nline4 // added by C\n";
    expect(doc1.getText("codemirror").toString()).toBe(expected);
    expect(doc2.getText("codemirror").toString()).toBe(expected);
    expect(doc3.getText("codemirror").toString()).toBe(expected);
  });

  it("preserves full state when compacting many sequential updates into a single snapshot", () => {
    const source = new Y.Doc();
    const updates: Uint8Array[] = [];
    source.on("update", (u) => updates.push(u));

    const text = source.getText("codemirror");
    const chunks = ["function ", "sum(a, b) ", "{\n  ", "return a + b;\n", "}"];
    for (const chunk of chunks) {
      text.insert(text.length, chunk);
    }

    const compacted = Y.mergeUpdates(updates);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, compacted);

    expect(restored.getText("codemirror").toString()).toBe("function sum(a, b) {\n  return a + b;\n}");
  });
});
