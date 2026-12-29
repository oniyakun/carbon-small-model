import { motion, useReducedMotion } from "motion/react";
import { SPRING } from "@/lib/motion";

// A desk still life. The steam appears when the shift starts.
export function WorkBreak({ online }: { online: boolean }) {
  const reduce = useReducedMotion();
  return (
    <svg className="desk-scene" aria-hidden viewBox="0 0 204 148" fill="none"
      stroke="#2b252a" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx="106" cy="121" rx="86" ry="11" stroke="none" fill="#120f1690" />
      <g transform="rotate(-9 70 94)">
        <rect x="29" y="43" width="75" height="81" rx="8" fill="#ae9bd6" />
        <rect x="24" y="37" width="75" height="82" rx="7" fill="#f2e8db" />
        <path d="M26 55h71" stroke="#c6b5a1"/>
        {[36, 52, 68, 84].map((x) => <path key={x} d={`M${x} 32v12`} strokeWidth={5} />)}
        <path d="M35 70l4 4 7-9 M35 86l4 4 7-9" stroke="#61987e" strokeWidth="3" />
        <path d="M53 71h30 M53 87h18 M53 103h24" stroke="#ad9b91" />
        <rect x="35" y="99" width="8" height="8" rx="2" stroke="#ad9b91" strokeWidth="2"/>
      </g>
      <motion.g animate={{ rotate: online && !reduce ? 4 : -3, y: online && !reduce ? -3 : 0 }}
        transition={SPRING.snappy} style={{ transformOrigin: "65% 83%" }}>
        <path d="M153 77C187 60 191 102 159 106" strokeWidth="15" />
        <path d="M153 77C187 60 191 102 159 106" stroke="#ffc185" strokeWidth="10" />
        <path d="M84 62h77l-3 38c-1 17-10 25-35 25s-34-8-36-25z" fill="#ffc58c" />
        <ellipse cx="122.5" cy="62" rx="38.5" ry="10.5" fill="#ffe3bc" />
        <path d="M91 65Q122 54 154 65Q126 76 91 65Z" fill="#83554c" stroke="none" />
        <path d="M96 82l1 13" stroke="#ffe8c9" strokeWidth="4" />
        <path d="M128 106c-5-5-13-10-12-16 1-7 9-7 12-2 3-6 11-5 12 1 1 6-8 14-12 17Z" fill="#fff0df" stroke="none" />
      </motion.g>
      <g stroke="#ffdaae" strokeWidth="3.2" className="desk-steam">
        <path d="M111 45c-11-12 8-15 0-27"/>
        <path d="M125 40c-8-12 9-14 2-28"/>
        <path d="M140 44c-7-9 7-12 3-20"/>
      </g>
      <path d="M165 28q1 11 10 12-9 2-10 12-2-10-11-12 9-1 11-12Z" fill="#ffdc98" stroke="none"/>
      <path d="M17 74h-9m11 8-6 4m62-58 3-10" stroke="#cfb9fc" />
    </svg>
  );
}
