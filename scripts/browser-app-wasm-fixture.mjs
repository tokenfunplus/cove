// (module (func (export "answer") (result i32) i32.const 42))
export const answerModule = Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0,
  1, 5, 1, 96, 0, 1, 127,
  3, 2, 1, 0,
  7, 10, 1, 6, 97, 110, 115, 119, 101, 114, 0, 0,
  10, 6, 1, 4, 0, 65, 42, 11,
);

// Run inside the packaged page under its own script policy.
export const queryAnswer = `
  const {default: encoded} = await import(new URL("./answer.wasm?cove-bytes", document.baseURI).href);
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const {instance} = await WebAssembly.instantiate(bytes);
  const [row] = await cove.sql.query("SELECT ? AS answer", [instance.exports.answer()]);
  window.wasmAnswer = row.answer;
`;
