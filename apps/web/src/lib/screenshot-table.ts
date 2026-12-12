export function screenshotTableCSV(rows: string[][]) {
  return rows.map(row => row.map(cell => {
    const trimmed = cell.trimStart();
    const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed.trimEnd());
    // OCR can transcribe text that a spreadsheet would interpret as a formula.
    const literal = /^[=+\-@]/.test(trimmed) && !number ? "'" + cell : cell;
    return '"' + literal.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}
