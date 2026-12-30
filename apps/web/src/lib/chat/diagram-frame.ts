import mermaid from "mermaid";

// A fresh opaque frame owns each render, including Mermaid's temporary DOM.
window.addEventListener("message", async (event) => {
  if (event.source !== parent || event.origin !== new URL(location.href).origin) return;
  const { content, theme } = event.data ?? {};
  try {
    // Reject configuration overrides, interactive links and embedded markup.
    if (typeof content !== "string" || content.length > 12_000 ||
        /%%\s*\{|^\s*---|\b(?:click|link|links|callback|href)\b|<\s*[a-z!/]|@\s*\{/im.test(content)) {
      throw new Error("Unsupported diagram");
    }
    const dark = theme === "dark";
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: dark ? "dark" : "default",
      htmlLabels: false,
      maxTextSize: 12_000,
      maxEdges: 100,
    });
    const { svg } = await mermaid.render("diagram", content);
    const documentSvg = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = documentSvg.documentElement;
    if (!(root instanceof SVGSVGElement)) throw new Error("Invalid diagram output");
    const { width, height } = root.viewBox.baseVal;
    if (!width || !height || width > 4096 || height > 4096 ||
        root.querySelector("a, image, foreignObject, script, use")) {
      throw new Error("Unsupported diagram output");
    }
    root.style.maxWidth = "none";
    root.setAttribute("width", String(width));
    root.setAttribute("height", String(height));
    root.style.display = "block";
    document.body.style.margin = "0";
    document.body.style.background = dark ? "#202124" : "#fff";
    document.body.replaceChildren(root);
    parent.postMessage({ diagramHeight: Math.ceil(height) }, event.origin);
  } catch {
    parent.postMessage({ diagramHeight: 0 }, event.origin);
  }
});
