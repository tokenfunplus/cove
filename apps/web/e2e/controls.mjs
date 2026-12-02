export async function chooseFrontOption(click, label, value, scope = "body") {
  await click(scope + " [role=combobox][aria-label=" + JSON.stringify(label) + "]");
  await click("[role=option][data-value=" + JSON.stringify(value) + "]");
}
