import { useEffect, useState } from "react";
import type { Skin } from "@/theme/skin";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";

export function harborLight(hour: number) {
  if (hour < 5 || hour >= 20) return "night";
  if (hour < 9) return "dawn";
  if (hour < 17) return "day";
  return "sunset";
}

function Harbor() {
  const [light, setLight] = useState(() => harborLight(new Date().getHours()));
  useEffect(() => {
    const update = () => setLight(harborLight(new Date().getHours()));
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <div className="relative mx-auto w-full max-w-[584px]" data-harbor={light} aria-hidden="true">
      <img
        className={light === "night" ? "hidden" : "w-full dark:hidden"}
        src={day}
        width={1460}
        height={400}
        alt=""
      />
      <img
        className={light === "night" ? "w-full" : "hidden w-full dark:block"}
        src={night}
        width={1460}
        height={400}
        alt=""
      />
      <span className="pointer-events-none absolute inset-0" />
    </div>
  );
}

export function SkinIllustration({ skin }: { skin: Exclude<Skin, "grove"> }) {
  if (skin === "continuum") return <Harbor />;
  return (
    <svg
      viewBox="0 0 220 190"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none mx-auto h-28 w-auto text-primary"
    >
      {skin === "blueprint" && (
        <g stroke="currentColor" strokeLinejoin="round">
          <path
            d="M15 140 122 78l84 48M22 77l161 93M110 8v165M47 61v66m125-66v66"
            strokeDasharray="3 5"
            opacity=".45"
          />
          {[100, 79, 58].map((y) => (
            <g key={y} transform={`translate(110 ${y})`}>
              <path d="m-66 0 66-36 66 36-66 36z" fill="var(--accent)" />
              <path d="m-66 0 66 36 66-36v6l-66 36-66-36z" fill="var(--card)" />
              <path d="m-44 0 44-24 44 24-44 24z" opacity=".55" />
              <path d="m-19 0 19-10 19 10-19 10z" fill="currentColor" />
            </g>
          ))}
          <path d="M15 32h10m-5-5v10m169 114h10m-5-5v10" />
        </g>
      )}
      {skin === "studio" && (
        <g transform="translate(110 95) rotate(-28)" stroke="currentColor">
          {Array.from({ length: 30 }, (_, line) => (
            <ellipse
              key={line}
              cx={(line - 15) * 1.55}
              cy="0"
              rx="47"
              ry="65"
              strokeWidth="1.45"
              transform={`rotate(${line * 3 - 44})`}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
