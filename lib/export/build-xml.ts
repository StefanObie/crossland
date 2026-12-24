import { create } from "xmlbuilder2";

export interface ExportRow {
  athleteNo: number;
  firstName: string;
  /** Empty for an athlete known by one name. */
  lastName: string;
  swimTime: string | null;
  runTime: string | null;
}

/** A row with both times, the only kind the XML may hold (selectXmlRows). */
export interface XmlRow extends ExportRow {
  swimTime: string;
  runTime: string;
}

/**
 * The names both export files hold. SA Biathlon's import needs a surname, so
 * an athlete known by one name has it in both fields.
 */
export function exportNames({ firstName, lastName }: ExportRow) {
  return { athleteName: firstName, athleteSurname: lastName || firstName };
}

/**
 * Builds the SA Biathlon results XML.
 *
 * Times pass through verbatim — both columns already store canonical
 * `mm:SS.ss`, so there is no formatting step to get wrong.
 *
 * Status (dns/dnf/dq) is deliberately not consulted — a recorded time is
 * exported as recorded, and anything that should not reach SA Biathlon is
 * removed from the file by hand.
 */
export function buildResultsXml(rows: XmlRow[]): string {
  const doc = create({ version: "1.0", encoding: "UTF-8" }).ele("results", {
    "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
  });

  for (const row of rows) {
    const { athleteName, athleteSurname } = exportNames(row);
    doc
      .ele("result")
      .ele("athleteNo")
      .txt(String(row.athleteNo))
      .up()
      .ele("athleteName")
      .txt(athleteName)
      .up()
      .ele("athleteSurname")
      .txt(athleteSurname)
      .up()
      .ele("runtime")
      .txt(row.runTime)
      .up()
      .ele("swimtime")
      .txt(row.swimTime)
      .up()
      .up();
  }

  // allowEmptyTags keeps an empty name as <athleteName></athleteName> rather
  // than the self-closing <athleteName/>. Identical to a conformant parser, but the
  // explicit pair is the safer shape for club-level software downstream.
  return doc.end({ prettyPrint: true, allowEmptyTags: true });
}
