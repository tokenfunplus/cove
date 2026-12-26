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
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      const hour = now.getHours();
      setLight(harborLight(hour));
      const next = new Date(now);
      next.setHours([5, 9, 17, 20].find(h => h > hour) ?? 29, 0, 0, 0);
      timer = window.setTimeout(update, next.getTime() - now.getTime());
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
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
      <svg viewBox="0 0 1460 400" className="pointer-events-none absolute inset-0 size-full overflow-visible" fill="none">
        <g className="harbor-stars" fill="#ffdc92">
          {[[296,102],[381,67],[642,91],[827,69],[708,43],[983,108],[1074,75],[1142,128]].map(([x,y],i) =>
            <path key={i} transform={`translate(${x} ${y}) scale(${i%2 ? .62:1})`} d="M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10" />)}
        </g>
        <g className="harbor-glints" strokeLinecap="round" strokeWidth="4" stroke="white">
          <path d="M325 314h38m38 18h48m-6-22h8m74 12h52m38 21h12m42-37h75m-58 42h32m220-64h51m42 14h65m-58 38h89m-257 8h33" />
          <path stroke="#ffcb88" d="M906 275h36m-78 42h58m-7 14h43m-84 26h18" />
        </g>
      </svg>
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
      {skin === "dune" && (
        <g fill="currentColor">
          <circle cx="128" cy="61" r="31" fill="#e89358" />
          <path d="M15 119Q50 69 104 85T208 89Q161 160 15 119" fill="var(--ambient)" />
          <path d="M12 126Q43 103 97 106T206 86Q167 135 70 137Z" opacity=".45" />
          <path d="M25 136Q93 111 184 121Q200 122 212 113Q144 171 25 136" />
          <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
            <path d="M42 49q10-2 15 5 3-9 10-10m-4 19q6-2 11 4 2-6 8-7" />
            <path d="M75 157q38 10 78-3" opacity=".5" />
          </g>
        </g>
      )}
      {skin === "lagoon" && (
        <g stroke="currentColor" strokeLinecap="round" strokeWidth="2">
          <circle cx="104" cy="86" r="65" fill="var(--accent)" stroke="none" />
          <path d="M57 114Q91 85 96 44V114Z" fill="currentColor" />
          <path d="M104 53L138 114H104Z" fill="var(--card)" />
          <path d="M51 121H151L133 134H67Z" fill="currentColor" />
          <path d="M125 51h44m-23 10h36M26 79h32m-43 9h31" opacity=".45" />
          {[0, 1, 2].map(i => <path key={i} transform={`translate(${i * 9} ${i * 10})`}
            d="M23 141q19-7 38 0t38 0 38 0 38 0" opacity={1 - i * .28} />)}
        </g>
      )}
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
