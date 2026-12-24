import ExcelJS from "exceljs";

import { exportNames, type ExportRow } from "@/lib/export/build-xml";

const HEADERS = [
  "athleteNo",
  "athleteName",
  "athleteSurname",
  "runtime",
  "swimtime",
];

/**
 * Builds the results workbook: the same order and field names as the XML
 * (buildResultsXml), on one plain sheet. Unlike the XML, it also holds
 * athletes with only one time, whose other time is left empty. Every cell is text, so Excel
 * never reinterprets a `mm:SS.ss` time as a date; only the header is bold.
 */
export async function buildResultsXlsx(rows: ExportRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Results");

  const header = sheet.addRow(HEADERS);
  header.font = { bold: true };

  for (const row of rows) {
    const { athleteName, athleteSurname } = exportNames(row);
    const added = sheet.addRow([
      String(row.athleteNo),
      athleteName,
      athleteSurname,
      row.runTime ?? "",
      row.swimTime ?? "",
    ]);
    added.eachCell((cell) => {
      cell.numFmt = "@";
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
