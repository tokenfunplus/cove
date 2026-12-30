import { useEffect, useRef, useState } from "react";
import { CodeBlock } from "@/components/chat/CodeBlock";
import { Button } from "@/components/ui/button";
import { messagesStyles } from "@/styles/messages";

function appearance() {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function MermaidBlock({ content, language }: { content: string; language: string }) {
  const [theme, setTheme] = useState(appearance);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(appearance()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  if (!content.trim() || content.length > 12_000) {
    return <CodeBlock content={content} language={language} />;
  }
  return <Diagram key={theme + content} content={content} language={language} theme={theme} />;
}

function Diagram({ content, language, theme }: { content: string; language: string; theme: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [height, setHeight] = useState(0);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!loaded || !element) return;
    let timeout: number | undefined;
    function receive(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.origin !== "null") return;
      window.clearTimeout(timeout);
      const size = event.data?.diagramHeight;
      if (Number.isInteger(size) && size > 0 && size <= 4096) {
        setHeight(size);
      } else {
        setFailed(true);
      }
    }
    // Hidden comparison cards have no layout for measuring SVG labels.
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(render);
    function render() {
      if (observer && !element?.clientWidth) return;
      observer?.disconnect();
      timeout = window.setTimeout(() => setFailed(true), 10_000);
      element?.contentWindow?.postMessage({ content, theme }, "*");
    }
    window.addEventListener("message", receive);
    if (observer) observer.observe(element);
    else render();
    return () => {
      window.clearTimeout(timeout);
      observer?.disconnect();
      window.removeEventListener("message", receive);
    };
  }, [content, loaded, theme]);

  return (
    <div className="relative min-w-0 max-w-full">
      {height > 0 && !failed && (
        <div className={messagesStyles.codeBlock_toolbar}>
          <span>Mermaid</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSource(!source)}>
            {source ? "Show diagram" : "Show source"}
          </Button>
        </div>
      )}
      {(!height || failed || source) && <CodeBlock content={content} language={language} />}
      {!failed && (
        <iframe
          ref={frame}
          title="Mermaid diagram"
          role="img"
          aria-label="Mermaid diagram"
          tabIndex={0}
          sandbox="allow-scripts"
          src="/assets/diagram.html"
          hidden={source}
          aria-hidden={!height || source}
          height={height ? Math.min(height, 480) : 480}
          className={height ? "w-full border-0" : "invisible absolute top-0 w-full border-0"}
          onLoad={() => setLoaded(true)}
        />
      )}
    </div>
  );
}
