export function screenshotTableCSV(rows: string[][]) {
  return rows.map(row => row.map(cell => {
    const trimmed = cell.trimStart();
    const negativeNumber = /^-\d+(?:\.\d+)?$/.test(trimmed);
    // OCR can transcribe text that a spreadsheet would interpret as a formula.
    const literal = /^[=+\-@]/.test(trimmed) && !negativeNumber ? "'" + cell : cell;
    return '"' + literal.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}
