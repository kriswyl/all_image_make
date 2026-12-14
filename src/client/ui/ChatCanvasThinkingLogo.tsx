import { useId } from "react";
import { BRAND } from "../../shared/brand.generated";
import "./thinking-logo.css";

export function ChatCanvasThinkingLogo({ active = false }: { active?: boolean }) {
  const id = useId();
  const silhouette = id + "-silhouette";
  const color = id + "-color";
  const liquid = id + "-liquid";
  const upper = id + "-upper";
  const lower = id + "-lower";

  return (
    <svg className="chatcanvas-thinking-logo" data-active={active} width="22" height="22" viewBox="0 0 22 22"
      aria-hidden="true" focusable="false">
      <defs>
        <mask id={silhouette} x="0" y="0" width="22" height="22" maskUnits="userSpaceOnUse" style={{ maskType: "alpha" }}>
          <image href={BRAND.web.mark} width="22" height="22" preserveAspectRatio="xMidYMid meet" />
        </mask>
        <linearGradient id={color} gradientUnits="userSpaceOnUse" x1="3" y1="0" x2="19" y2="22">
          <stop stopColor="#77C9C7" />
          <stop offset=".54" stopColor="#9898E2" />
          <stop offset="1" stopColor="#E2A5CC" />
        </linearGradient>
        <path id={liquid} fill={`url(#${color})`} d="M0 -1.6 C4 -3.2 7 -3.3 11 -1.4 S18 -0.5 22 -2 V26 H0 Z" />
        {/* Split the existing 256 px transparency mask along the gap between its two pieces. */}
        <clipPath id={upper}>
          <path transform="scale(.0859375)" d="M0 0H256V115H94V213L97 220L101 227V256H0Z" />
        </clipPath>
        <clipPath id={lower}>
          <path transform="scale(.0859375)" d="M256 115H94V213L97 220L101 227V256H256Z" />
        </clipPath>
      </defs>
      {[upper, lower].map((clip, index) => (
        <g key={clip} className={`chatcanvas-thinking-piece ${index === 0 ? "is-upper" : "is-lower"}`}>
          <g clipPath={`url(#${clip})`} mask={`url(#${silhouette})`}>
            <rect className="chatcanvas-thinking-logo-base" width="22" height="22" />
            <g className="chatcanvas-thinking-logo-color">
              <use className="chatcanvas-thinking-logo-liquid" href={`#${liquid}`} />
            </g>
          </g>
        </g>
      ))}
    </svg>
  );
}
