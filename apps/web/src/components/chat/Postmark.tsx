export function Postmark({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 140 86"
      className={className}
      fill="none"
    >
      <g transform="rotate(9 99 40)">
        <rect x="67" y="4" width="59" height="74" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 2" />
        <path d="M71 8H122V74H71Z" fill="currentColor" opacity=".13" />
        <path d="M76 49L100 18L99 48L76 49ZM103 25L103 47L117 48ZM75 51H117L111 56H82ZM75 58Q81 56 91 58T117 58V60Q107 62 91 60T75 60ZM77 63Q85 62 95 63T115 63V64Q100 66 95 65T77 64Z" fill="currentColor" />
        <circle cx="85" cy="25" r="6.4" className="fill-current" />
        <path d="M72 9H121V73H72Z" stroke="currentColor" opacity=".6" />
      </g>
      <g stroke="currentColor" strokeWidth="1.3" opacity=".63">
        <circle cx="62" cy="54" r="26" />
        <circle cx="62" cy="54" r="23" />
        {[45, 51, 57, 63].map(y => (
          <path key={y} d={'M2 '+y+'q10 -8 21 0t22 0t22 0t22 0'} />
        ))}
      </g>
    </svg>
  );
}
