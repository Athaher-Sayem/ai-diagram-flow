import type { SVGProps } from "react";

export function StageMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M3.75 19V9.6C3.75 6.3 6.3 3.75 9.6 3.75h4.8c3.3 0 5.85 2.55 5.85 5.85V19"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M7.25 16.6 15.9 12l-8.65-4.6v9.2Z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M3 19h18"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
