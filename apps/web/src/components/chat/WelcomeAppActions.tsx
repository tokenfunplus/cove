import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { AppStarters, type chatApps } from "./AppDiscovery";

const AppPicker = lazy(() => import("@/components/miniapps/AppPicker"));

export function WelcomeAppActions({ apps, startDraft }: {
  apps: ReturnType<typeof chatApps>;
  startDraft: (body?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [instance, setInstance] = useState<string>();
  const [question, setQuestion] = useState<string>();
  return (
    <>
      <AppStarters
        apps={apps}
        open={(id, intent) => {
          setInstance(id);
          setQuestion(intent);
          setOpen(true);
        }}
      />
      {open && (
        <Suspense fallback={null}>
          <AppPicker
            key={instance ?? "all"}
            surface="chat"
            initialInstance={instance}
            introduction={
              question &&
              !instance && (
                <section
                  aria-label="Apps with due questions"
                  className="space-y-2"
                >
                  <p>Choose an app to find its due questions.</p>
                  {apps.flatMap((app) =>
                    app.actions
                      .filter(
                        (action) =>
                          action.op === "query" &&
                          /\bdue\b/i.test(action.title),
                      )
                      .map((action) => (
                        <Button
                          key={app.instance.id + action.title}
                          variant="outline"
                          onClick={() => setInstance(app.instance.id)}
                        >
                          {app.instance.name} · {action.title}
                        </Button>
                      )),
                  )}
                </section>
              )
            }
            close={() => setOpen(false)}
            attach={(body) => {
              setOpen(false);
              startDraft(body);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
