import { describe, expect, it } from "vitest";

import { buildResultsXml, type XmlRow } from "./build-xml";

const row = (overrides: Partial<XmlRow> = {}): XmlRow => ({
  athleteNo: 90106,
  firstName: "Ada",
  lastName: "van der Fictional",
  swimTime: "01:01.50",
  runTime: "02:11.20",
  ...overrides,
});

describe("buildResultsXml", () => {
  it("emits the declaration and a results root with the xsi namespace", () => {
    const xml = buildResultsXml([]);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain(
      '<results xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    );
  });

  it("writes every field of a complete row", () => {
    const xml = buildResultsXml([row()]);
    expect(xml).toContain("<athleteNo>90106</athleteNo>");
    expect(xml).toContain("<swimtime>01:01.50</swimtime>");
    expect(xml).toContain("<runtime>02:11.20</runtime>");
    expect(xml).toContain("<athleteName>Ada</athleteName>");
    expect(xml).toContain("<athleteSurname>van der Fictional</athleteSurname>");
  });

  it("emits an explicit empty pair for an empty name", () => {
    const xml = buildResultsXml([row({ firstName: "", lastName: "" })]);
    expect(xml).toContain("<athleteName></athleteName>");
    expect(xml).not.toContain("<athleteName/>");
  });

  it("gives an athlete known by one name that name as the surname too", () => {
    const xml = buildResultsXml([row({ firstName: "Ada", lastName: "" })]);
    expect(xml).toContain("<athleteName>Ada</athleteName>");
    expect(xml).toContain("<athleteSurname>Ada</athleteSurname>");
  });

  it("orders the fields athleteNo, athleteName, athleteSurname, runtime, swimtime", () => {
    const xml = buildResultsXml([row()]);
    const order = [
      "<athleteNo>",
      "<athleteName>",
      "<athleteSurname>",
      "<runtime>",
      "<swimtime>",
    ].map((tag) => xml.indexOf(tag));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);
  });

  it("exports a recorded time regardless of status", () => {
    // A DQ'd athlete's time is passed through as recorded; the XML carries
    // no status and the operator strips such rows by hand.
    const xml = buildResultsXml([row({ athleteNo: 42 })]);
    expect(xml).toContain("<runtime>02:11.20</runtime>");
  });

  it("escapes characters that would otherwise malform the file", () => {
    const xml = buildResultsXml([
      row({ firstName: "Renée", lastName: "Müller & Sons <test>" }),
    ]);
    expect(xml).toContain("<athleteName>Renée</athleteName>");
    expect(xml).toContain("Müller &amp; Sons &lt;test&gt;");
    expect(xml).not.toContain("& Sons");
  });

  it("preserves the order it is given", () => {
    const xml = buildResultsXml([
      row({ athleteNo: 1 }),
      row({ athleteNo: 2 }),
      row({ athleteNo: 3 }),
    ]);
    expect(xml.indexOf("<athleteNo>1<")).toBeLessThan(
      xml.indexOf("<athleteNo>2<"),
    );
    expect(xml.indexOf("<athleteNo>2<")).toBeLessThan(
      xml.indexOf("<athleteNo>3<"),
    );
  });

  it("emits one result element per row", () => {
    const xml = buildResultsXml([row({ athleteNo: 1 }), row({ athleteNo: 2 })]);
    expect(xml.match(/<result>/g)).toHaveLength(2);
  });
});
