export function diagramFor(prompt: string, body: string) {
  if (body.length > 10000 || /[\x60<>]/.test(body.replaceAll("->", ""))) return;
  if (/projectile motion|ballistic trajectory|\u629b\u4f53\u8fd0\u52a8/iu.test(prompt))
    return "trajectory" as const;
  if (!/flow|pipeline|diagram|map|process|\u6d41\u7a0b/iu.test(prompt)) return;
  const paths = body
    .split("\n")
    .filter((line) => /→|->/.test(line))
    .map((line) => line.replace(/^[-*] /, "").split(/\s*(?:→|->)\s*/));
  if (
    paths.length &&
    paths.length <= 6 &&
    paths.every(
      (path) =>
        path.length >= 2 && path.length <= 7 && path.every((label) => label && label.length <= 42),
    )
  )
    return paths;
}
