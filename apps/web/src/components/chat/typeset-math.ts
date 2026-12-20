import katex from "katex";
import "katex/dist/katex.min.css";

// Loaded locally only when a complete formula first needs typesetting.
export function typeset(expression: string, display: boolean): string | undefined {
  try {
    let denied = false;
    const html = katex.renderToString(expression, {
      displayMode: display,
      output: "htmlAndMathml",
      throwOnError: true,
      strict: "ignore",
      trust: () => {
        denied = true;
        return false;
      },
      maxExpand: 1000,
      maxSize: 20,
      // Each expression gets fresh macro state, including during streaming.
      macros: {},
    });
    return denied ? undefined : html;
  } catch {
    // Render the original source as React text, never an HTML error message.
  }
}
