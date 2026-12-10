/**
 * Hand-drawn SVG art for North Pole Calling: no image files, no licences,
 * crisp on every screen. Each piece uses its own gradient ids, so render each
 * one at most once per page (or pass a different `uid`).
 */

type ArtProps = { className?: string; uid?: string };

export function HollySprig({ className, flip = false }: { className?: string; flip?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 64 32" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M4 22c8-2 14-8 18-16 2 6 7 9 13 9-4 3-6 7-6 12-5-4-14-6-25-5z" fill="#2f6b3f" />
      <path d="M22 6c1 7-1 14-8 18" stroke="#1d4a2c" strokeWidth="1.2" fill="none" />
      <path d="M30 20c7-4 15-5 26-3-5 3-7 7-7 12-4-3-9-4-14-3 1-2 0-4-5-6z" fill="#3a7d4b" />
      <path d="M33 20c7 0 14 3 18 8" stroke="#1d4a2c" strokeWidth="1.2" fill="none" />
      <circle cx="27" cy="21" r="3.6" fill="#c0262f" />
      <circle cx="32" cy="24" r="3.4" fill="#a81d27" />
      <circle cx="25.5" cy="26" r="3.2" fill="#d23038" />
      <circle cx="26" cy="20" r="1" fill="#ffd9d0" opacity=".8" />
    </svg>
  );
}

export function TreeMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2l3 5h-2l4 5h-2.5l4.5 6H5l4.5-6H7l4-5H9z" fill="currentColor" />
      <rect x="10.8" y="18" width="2.4" height="3.5" fill="currentColor" />
    </svg>
  );
}

/** A thin gold rule with a little tree in the middle, like the mockup. */
export function Divider({ className }: { className?: string }) {
  return (
    <div className={`divider ${className ?? ""}`} aria-hidden="true">
      <span />
      <TreeMark className="divider-tree" />
      <span />
    </div>
  );
}

/** The North Pole village under the northern lights: the hero of the Book screen. */
export function VillageScene({ className, uid = "v" }: ArtProps) {
  const id = (s: string) => `${uid}-${s}`;
  return (
    <svg className={className} viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Santa's workshop village at the North Pole under the northern lights">
      <defs>
        <linearGradient id={id("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#081a2b" />
          <stop offset=".55" stopColor="#123b4a" />
          <stop offset="1" stopColor="#2c5a63" />
        </linearGradient>
        <linearGradient id={id("aurora")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3cf0a0" stopOpacity="0" />
          <stop offset=".35" stopColor="#3cf0a0" stopOpacity=".75" />
          <stop offset=".7" stopColor="#5fd4ff" stopOpacity=".55" />
          <stop offset="1" stopColor="#b48cff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id("glow")} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffd98a" stopOpacity=".95" />
          <stop offset="1" stopColor="#ffb347" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("snow")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7fbfc" />
          <stop offset="1" stopColor="#dbe7ec" />
        </linearGradient>
        <filter id={id("blur")} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>

      <rect width="400" height="300" fill={`url(#${id("sky")})`} />
      {/* stars */}
      <g fill="#fff">
        {[
          [22, 18, 1.1], [64, 40, 0.8], [98, 14, 1.3], [140, 32, 0.7], [182, 10, 1], [236, 28, 0.9], [270, 12, 1.2],
          [318, 36, 0.8], [356, 16, 1.1], [384, 44, 0.7], [44, 70, 0.6], [210, 58, 0.6], [300, 66, 0.7], [120, 76, 0.5],
        ].map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} opacity={0.55 + (i % 3) * 0.15} className="twinkle" style={{ animationDelay: `${(i % 5) * 0.7}s` }} />
        ))}
      </g>
      {/* northern lights */}
      <g filter={`url(#${id("blur")})`} className="aurora">
        <path d="M-10 110 C 60 40, 120 120, 190 60 S 330 20, 420 70 L 420 95 C 330 50, 260 110, 190 90 S 70 80, -10 140 Z" fill={`url(#${id("aurora")})`} opacity=".8" />
        <path d="M40 60 C 120 20, 200 80, 280 30 S 380 30, 420 20 L 420 34 C 360 50, 300 70, 260 60 S 120 50, 40 80 Z" fill={`url(#${id("aurora")})`} opacity=".5" />
      </g>
      {/* mountains */}
      <path d="M0 170 L60 120 L100 150 L160 95 L220 150 L270 110 L330 160 L370 130 L400 150 L400 200 L0 200 Z" fill="#294b5a" />
      <path d="M160 95 L176 110 L168 108 L160 116 L152 108 L144 110 Z M270 110 L283 122 L276 121 L270 127 L264 121 L257 122 Z M60 120 L72 131 L66 130 L60 135 L54 130 L48 131 Z" fill="#eef5f7" />
      <path d="M0 190 L50 160 L110 185 L170 150 L240 188 L300 158 L360 182 L400 168 L400 220 L0 220 Z" fill="#1f3f4a" />

      {/* back trees */}
      <g fill="#183a2c">
        {[18, 44, 352, 378, 330].map((x, i) => (
          <path key={i} d={`M${x} ${172 + (i % 2) * 6} l10 22 h-6 l8 16 h-24 l8 -16 h-6 z`} />
        ))}
      </g>

      {/* left cottage */}
      <g>
        <rect x="40" y="190" width="58" height="44" fill="#6e3b22" />
        <path d="M34 192 L69 162 L104 192 Z" fill="#7b2a22" />
        <path d="M32 194 L69 160 L106 194 L100 196 L69 168 L38 196 Z" fill="#f5f8f9" />
        <rect x="50" y="202" width="14" height="14" rx="2" fill="#ffcf6b" />
        <rect x="74" y="202" width="14" height="14" rx="2" fill="#ffcf6b" />
        <circle cx="57" cy="209" r="16" fill={`url(#${id("glow")})`} opacity=".55" />
        <circle cx="81" cy="209" r="16" fill={`url(#${id("glow")})`} opacity=".55" />
        <rect x="84" y="166" width="8" height="16" fill="#5a2f1b" />
        <rect x="82" y="163" width="12" height="4" rx="2" fill="#f5f8f9" />
      </g>

      {/* the workshop */}
      <g>
        <rect x="128" y="168" width="144" height="74" fill="#7a4326" />
        <path d="M118 172 L200 112 L282 172 Z" fill="#8c2c24" />
        <path d="M114 175 L200 108 L286 175 L278 178 L200 118 L122 178 Z" fill="#f7fafb" />
        <path d="M188 112 h24 v-22 h-24 z" fill="#6b3a22" />
        <path d="M200 70 l8 14 h-16 z M200 78 l10 16 h-20 z" fill="#2f6b3f" />
        <circle cx="200" cy="68" r="3" fill="#ffd45e" />
        {/* doors and windows */}
        <path d="M184 242 v-30 a16 16 0 0 1 32 0 v30 z" fill="#ffc35a" />
        <path d="M200 196 v46" stroke="#a85f2a" strokeWidth="2" />
        <circle cx="200" cy="222" r="34" fill={`url(#${id("glow")})`} opacity=".6" />
        <rect x="142" y="184" width="26" height="22" rx="3" fill="#ffcf6b" />
        <rect x="232" y="184" width="26" height="22" rx="3" fill="#ffcf6b" />
        <path d="M155 184 v22 M142 195 h26 M245 184 v22 M232 195 h26" stroke="#a85f2a" strokeWidth="1.5" />
        <circle cx="155" cy="195" r="22" fill={`url(#${id("glow")})`} opacity=".45" />
        <circle cx="245" cy="195" r="22" fill={`url(#${id("glow")})`} opacity=".45" />
        {/* sign */}
        <rect x="158" y="146" width="84" height="22" rx="4" fill="#9e1b2c" stroke="#e7c873" strokeWidth="1.5" />
        <text x="200" y="161" textAnchor="middle" fontFamily="Georgia, serif" fontStyle="italic" fontSize="11" fill="#fff6dc">
          Santa&apos;s Workshop
        </text>
        {/* garland */}
        <path d="M128 172 q18 10 36 0 q18 10 36 0 q18 10 36 0 q18 10 36 0" stroke="#2f6b3f" strokeWidth="4" fill="none" />
        {[146, 182, 218, 254].map((x) => (
          <circle key={x} cx={x} cy={178} r="2.4" fill="#e2333d" />
        ))}
      </g>

      {/* right cottage */}
      <g>
        <rect x="300" y="196" width="54" height="40" fill="#6e3b22" />
        <path d="M294 198 L327 170 L360 198 Z" fill="#7b2a22" />
        <path d="M292 200 L327 168 L362 200 L356 202 L327 176 L298 202 Z" fill="#f5f8f9" />
        <rect x="318" y="206" width="18" height="16" rx="2" fill="#ffcf6b" />
        <circle cx="327" cy="214" r="18" fill={`url(#${id("glow")})`} opacity=".55" />
      </g>

      {/* snow ground */}
      <path d="M0 232 C 80 222, 140 246, 220 236 S 340 226, 400 236 L400 300 L0 300 Z" fill={`url(#${id("snow")})`} />
      <path d="M0 262 C 90 252, 170 272, 260 260 S 360 256, 400 262 L400 300 L0 300 Z" fill="#ffffff" opacity=".8" />

      {/* front trees */}
      <g>
        {[
          [14, 222, 1.2],
          [104, 236, 0.8],
          [372, 226, 1.1],
        ].map(([x, y, s], i) => (
          <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
            <path d="M0 -40 l14 20 h-7 l12 16 h-8 l12 16 h-46 l12 -16 h-8 l12 -16 h-7 z" fill="#1f5236" />
            <path d="M0 -40 l6 9 h-12 z M-7 -20 h14 l-3 4 h-8 z M-12 -4 h24 l-3 4 h-18 z" fill="#f5f8f9" opacity=".9" />
            <rect x="-3" y="12" width="6" height="8" fill="#5a2f1b" />
          </g>
        ))}
      </g>

      {/* letters to Santa mailbox */}
      <g transform="translate(262 236)">
        <rect x="-2" y="12" width="6" height="26" fill="#5a2f1b" />
        <path d="M-16 -8 h34 v20 h-34 z" fill="#b8202f" />
        <path d="M-16 -8 a17 10 0 0 1 34 0 z" fill="#9e1b2c" />
        <path d="M-18 -10 a19 11 0 0 1 38 0" stroke="#f7fafb" strokeWidth="3" fill="none" />
        <rect x="-10" y="0" width="22" height="3" rx="1.5" fill="#5e0e17" />
        <text x="1" y="10" textAnchor="middle" fontSize="4.6" fill="#fff6dc" fontFamily="Georgia, serif">Letters</text>
      </g>

      {/* elves */}
      <g>
        <Elf x={112} y={250} />
        <Elf x={292} y={254} flip />
      </g>
    </svg>
  );
}

function Elf({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <ellipse cx="0" cy="18" rx="9" ry="2.4" fill="#000" opacity=".12" />
      <path d="M-6 4 h12 l2 13 h-16 z" fill="#2f7a46" />
      <path d="M-6 4 h12 v3 h-12 z" fill="#c0262f" />
      <circle cx="0" cy="-2" r="5.5" fill="#f2c7a5" />
      <path d="M-6 -4 q6 -14 16 -10 q-5 2 -4 6 z" fill="#c0262f" />
      <circle cx="10" cy="-14" r="1.8" fill="#fff" />
      <path d="M-6 -4 h12" stroke="#fff" strokeWidth="2" />
      <rect x="8" y="6" width="9" height="8" fill="#e8b33c" />
      <path d="M12.5 6 v8 M8 10 h9" stroke="#b8202f" strokeWidth="1.4" />
    </g>
  );
}

/** Santa in his gold frame by the fire: the face of the Talk screen. */
export function SantaPortrait({ className, uid = "s" }: ArtProps) {
  const id = (s: string) => `${uid}-${s}`;
  return (
    <svg className={className} viewBox="0 0 200 200" role="img" aria-label="Santa Claus smiling by the fire">
      <defs>
        <radialGradient id={id("bg")} cx=".3" cy=".75" r=".9">
          <stop offset="0" stopColor="#ffcf7a" />
          <stop offset=".45" stopColor="#c8712f" />
          <stop offset="1" stopColor="#4a2414" />
        </radialGradient>
        <linearGradient id={id("hat")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d42a35" />
          <stop offset="1" stopColor="#8e1622" />
        </linearGradient>
        <radialGradient id={id("skin")} cx=".45" cy=".4" r=".7">
          <stop offset="0" stopColor="#ffdcc2" />
          <stop offset="1" stopColor="#eab394" />
        </radialGradient>
        <linearGradient id={id("beard")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e7e9ee" />
        </linearGradient>
        <clipPath id={id("clip")}>
          <circle cx="100" cy="100" r="92" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id("clip")})`}>
        <rect width="200" height="200" fill={`url(#${id("bg")})`} />
        {/* bookshelf and window hints */}
        <rect x="150" y="30" width="44" height="120" fill="#3b1e12" opacity=".55" />
        {[44, 68, 92, 116].map((y) => (
          <g key={y}>
            <rect x="152" y={y} width="40" height="3" fill="#24120a" />
            <rect x="155" y={y - 16} width="6" height="16" fill="#8e1622" />
            <rect x="162" y={y - 14} width="5" height="14" fill="#2f6b3f" />
            <rect x="168" y={y - 17} width="7" height="17" fill="#c9a14a" />
            <rect x="176" y={y - 12} width="5" height="12" fill="#5a2f1b" />
          </g>
        ))}
        <circle cx="34" cy="168" r="40" fill="#ffb347" opacity=".35" />
        {/* coat */}
        <path d="M20 200 C 30 150, 60 138, 100 138 S 170 150, 180 200 Z" fill="#a81d27" />
        <path d="M86 150 h28 v50 h-28 z" fill="#f4f4f6" opacity=".9" />
        {/* beard */}
        <path d="M52 104 C 46 140, 70 176, 100 180 C 130 176, 154 140, 148 104 C 140 120, 124 128, 100 128 C 76 128, 60 120, 52 104 Z" fill={`url(#${id("beard")})`} />
        {/* face */}
        <ellipse cx="100" cy="100" rx="38" ry="40" fill={`url(#${id("skin")})`} />
        <circle cx="78" cy="108" r="8" fill="#f28c8c" opacity=".55" />
        <circle cx="122" cy="108" r="8" fill="#f28c8c" opacity=".55" />
        {/* eyes, smiling */}
        <path d="M80 96 q6 -6 12 0" stroke="#3a2418" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M108 96 q6 -6 12 0" stroke="#3a2418" strokeWidth="2.6" fill="none" strokeLinecap="round" />
        {/* spectacles */}
        <circle cx="86" cy="96" r="9" fill="#fff" fillOpacity=".12" stroke="#c9a14a" strokeWidth="1.8" />
        <circle cx="114" cy="96" r="9" fill="#fff" fillOpacity=".12" stroke="#c9a14a" strokeWidth="1.8" />
        <path d="M95 95 q5 -3 10 0" stroke="#c9a14a" strokeWidth="1.6" fill="none" />
        {/* brows */}
        <path d="M76 84 q10 -8 20 -2 M104 82 q10 -6 20 2" stroke="#f4f4f6" strokeWidth="5" fill="none" strokeLinecap="round" />
        {/* nose */}
        <ellipse cx="100" cy="108" rx="7" ry="6" fill="#ee9f86" />
        {/* moustache and smile */}
        <path d="M100 116 C 90 110, 72 114, 66 126 C 80 124, 92 126, 100 120 C 108 126, 120 124, 134 126 C 128 114, 110 110, 100 116 Z" fill="#ffffff" />
        <path d="M90 130 q10 8 20 0" stroke="#8e3a2a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        {/* hat */}
        <path d="M58 76 C 62 40, 100 18, 136 30 C 160 38, 172 60, 168 90 C 160 70, 146 56, 128 56 L 64 74 Z" fill={`url(#${id("hat")})`} />
        <path d="M54 70 C 80 58, 120 56, 148 70 C 150 78, 148 84, 146 88 C 120 74, 82 76, 56 88 C 52 82, 52 76, 54 70 Z" fill="#fbfbfd" />
        <circle cx="168" cy="96" r="13" fill="#fbfbfd" />
        {/* holly on the hat */}
        <path d="M62 66 c5 -8 12 -9 18 -6 c-5 1 -7 5 -7 9 c-3 -3 -7 -4 -11 -3z" fill="#2f6b3f" />
        <circle cx="70" cy="68" r="3" fill="#c0262f" />
        <circle cx="75" cy="70" r="2.6" fill="#d23038" />
      </g>
      <circle cx="100" cy="100" r="93" fill="none" stroke="#c9a14a" strokeWidth="6" />
      <circle cx="100" cy="100" r="97" fill="none" stroke="#7a5a1f" strokeWidth="1.5" opacity=".6" />
    </svg>
  );
}

/** A little brass sleigh bell for the portrait's edge. */
export function SleighBell({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 52" aria-hidden="true">
      <defs>
        <radialGradient id="bell-g" cx=".35" cy=".35" r=".8">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset=".5" stopColor="#d9ac45" />
          <stop offset="1" stopColor="#7a5a1f" />
        </radialGradient>
      </defs>
      <path d="M20 6 h8 v6 h-8z" fill="#7a5a1f" />
      <circle cx="24" cy="30" r="18" fill="url(#bell-g)" />
      <path d="M10 30 h28" stroke="#7a5a1f" strokeWidth="2" />
      <path d="M14 40 h20" stroke="#4a330f" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="12" cy="40" r="2.4" fill="#4a330f" />
      <circle cx="36" cy="40" r="2.4" fill="#4a330f" />
    </svg>
  );
}

/** Santa's notebook: a red leather book with a gold snowflake. */
export function NotebookArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 220 120" aria-hidden="true">
      <path d="M10 70 c20 -30 50 -40 70 -36 c-10 6 -14 16 -12 26 c-18 -6 -38 -2 -58 10z" fill="#2f6b3f" />
      <path d="M210 70 c-20 -30 -50 -40 -70 -36 c10 6 14 16 12 26 c18 -6 38 -2 58 10z" fill="#3a7d4b" />
      <g transform="rotate(-8 110 64)">
        <rect x="62" y="22" width="96" height="76" rx="6" fill="#7e1520" />
        <rect x="66" y="26" width="88" height="68" rx="4" fill="#a81d27" />
        <rect x="150" y="26" width="10" height="68" fill="#f3e6c8" />
        <path d="M152 30 v60 M155 30 v60 M158 30 v60" stroke="#d9c79a" strokeWidth=".8" />
        <rect x="74" y="34" width="70" height="52" rx="3" fill="none" stroke="#c9a14a" strokeWidth="2" />
        <g stroke="#e7c873" strokeWidth="2.6" strokeLinecap="round" transform="translate(109 60)">
          <path d="M0 -16 v32 M-14 -8 l28 16 M-14 8 l28 -16" />
          <path d="M-4 -12 l4 4 l4 -4 M-4 12 l4 -4 l4 4" fill="none" />
        </g>
      </g>
      <path d="M150 18 c18 -10 34 -10 44 -4 c-14 2 -30 10 -40 22z" fill="#f3e6c8" stroke="#c9a14a" strokeWidth="1" />
      <circle cx="92" cy="98" r="5" fill="#c0262f" />
      <circle cx="100" cy="101" r="4.4" fill="#d23038" />
    </svg>
  );
}

const ADVENTURE_ART = {
  workshop: function WorkshopArt() {
    return (
      <>
        <rect width="120" height="90" fill="#5a3320" />
        <rect y="0" width="120" height="44" fill="#6d3f26" />
        <circle cx="60" cy="16" r="22" fill="#ffcf6b" opacity=".35" />
        <path d="M54 4 h12 l-2 10 h-8z" fill="#c9a14a" />
        <circle cx="60" cy="16" r="4" fill="#fff1b8" />
        <rect y="58" width="120" height="32" fill="#8a5330" />
        {/* toy train */}
        <rect x="20" y="46" width="26" height="14" rx="2" fill="#c0262f" />
        <rect x="24" y="38" width="10" height="10" fill="#2f6b3f" />
        <rect x="48" y="50" width="20" height="10" rx="2" fill="#2f6b3f" />
        <rect x="70" y="50" width="20" height="10" rx="2" fill="#e8b33c" />
        {[26, 40, 54, 62, 76, 84].map((x) => (
          <circle key={x} cx={x} cy={62} r="3.4" fill="#2b2118" />
        ))}
        {/* presents */}
        <rect x="92" y="34" width="18" height="18" fill="#c0262f" />
        <path d="M101 34 v18 M92 43 h18" stroke="#e7c873" strokeWidth="2" />
        <rect x="6" y="26" width="12" height="12" fill="#3a7d4b" />
        <path d="M12 26 v12 M6 32 h12" stroke="#fff" strokeWidth="1.5" />
      </>
    );
  },
  barn: function BarnArt() {
    return (
      <>
        <rect width="120" height="90" fill="#4a2c1a" />
        <path d="M0 0 h120 v30 h-120z" fill="#5d3922" />
        <path d="M0 30 h120" stroke="#3a2214" strokeWidth="3" />
        <path d="M0 90 v-24 q60 -10 120 0 v24z" fill="#c9a14a" opacity=".55" />
        {/* reindeer head */}
        <g transform="translate(60 56)">
          <path d="M-10 -18 c-6 -14 -18 -16 -22 -28 M-14 -26 l-10 -2 M-20 -38 l-8 2 M10 -18 c6 -14 18 -16 22 -28 M14 -26 l10 -2 M20 -38 l8 2" stroke="#e8d6a6" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <ellipse cx="-14" cy="-14" rx="7" ry="4" fill="#8a5a36" transform="rotate(-30 -14 -14)" />
          <ellipse cx="14" cy="-14" rx="7" ry="4" fill="#8a5a36" transform="rotate(30 14 -14)" />
          <path d="M-12 -16 C -14 4, -8 22, 0 24 C 8 22, 14 4, 12 -16 C 6 -22, -6 -22, -12 -16 Z" fill="#a46b42" />
          <path d="M-7 8 C -6 18, 6 18, 7 8 Z" fill="#d6b28c" />
          <circle cx="-5" cy="-4" r="2.2" fill="#1b120c" />
          <circle cx="5" cy="-4" r="2.2" fill="#1b120c" />
          <circle cx="0" cy="18" r="3.6" fill="#2b1a10" />
          <path d="M-12 14 q12 10 24 0" stroke="#c0262f" strokeWidth="3" fill="none" />
          <circle cx="0" cy="20" r="2.2" fill="#e8b33c" />
        </g>
      </>
    );
  },
  hangar: function HangarArt() {
    return (
      <>
        <rect width="120" height="90" fill="#2a3a46" />
        <path d="M10 90 v-50 q50 -40 100 0 v50" fill="#3b4b58" />
        <path d="M20 90 v-44 q40 -30 80 0 v44" fill="#1d2a33" />
        {[30, 45, 60, 75, 90].map((x) => (
          <circle key={x} cx={x} cy={30 + Math.abs(60 - x) / 3} r="1.6" fill="#ffd45e" />
        ))}
        {/* sleigh */}
        <g transform="translate(60 66)">
          <path d="M-34 10 q-8 0 -8 -6 M-36 14 h62 q12 0 14 -10" stroke="#c9a14a" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M-30 8 C -32 -10, -22 -16, -10 -16 L 16 -16 C 26 -16, 30 -10, 30 -2 L 30 8 Z" fill="#b8202f" />
          <path d="M-30 8 C -32 -10, -22 -16, -10 -16" stroke="#e7c873" strokeWidth="2" fill="none" />
          <path d="M-24 -2 h44" stroke="#e7c873" strokeWidth="1.6" />
          <rect x="-4" y="-26" width="14" height="12" fill="#2f6b3f" />
          <path d="M3 -26 v12 M-4 -20 h14" stroke="#e7c873" strokeWidth="1.5" />
          <rect x="10" y="-22" width="10" height="8" fill="#e8b33c" />
        </g>
      </>
    );
  },
} as const;

export function AdventureArt({ kind, className }: { kind: keyof typeof ADVENTURE_ART; className?: string }) {
  const Art = ADVENTURE_ART[kind];
  return (
    <svg className={className} viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Art />
    </svg>
  );
}
