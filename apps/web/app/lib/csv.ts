/** Quotes a CSV cell and neutralises spreadsheet formulas (CSV injection). */
export function csvCell(value: string | number | null | undefined) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export const csvRow = (values: (string | number | null | undefined)[]) => values.map(csvCell).join(",");
