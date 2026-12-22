import * as React from "react";
import { cn } from "@/lib/utils";

export interface CraftIconProps {
  className?: string;
}

/**
 * Custom Duotone Ink-Sticker & Editorial Micro-Icon System for VN.ITJobs.
 *
 * Design language: Playful Startup Craft (Figma / Notion / Cal.com).
 * - Offset pastel fill layers + crisp dark ink outline (#18181B, 1.75px, round caps)
 * - Strictly Tri-Tone semantic palette (Emerald · Sky · Coral · Amber accent)
 * - Zero emojis, zero generic Lucide-in-a-flat-square clichés.
 */

/* ========================================================================== */
/* 1. Large Bento & Hero Spot Sticker Icons (viewBox 0 0 44 44)               */
/* ========================================================================== */

/** Tile 1 (Mint): Payslip + stacked VND coins sticker (replaces Lucide Calculator). */
export function SalaryCoinsIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-11 w-11 shrink-0", className)}
    >
      {/* Offset pastel paper backplate */}
      <rect
        x="7"
        y="7"
        width="25"
        height="31"
        rx="6"
        transform="rotate(-6 7 7)"
        fill="#A7F3D0"
      />
      {/* Main payslip card */}
      <rect
        x="7"
        y="5.5"
        width="24"
        height="31"
        rx="5.5"
        fill="#FFFFFF"
        stroke="#18181B"
        strokeWidth="1.8"
      />
      {/* Top emerald bar inside payslip */}
      <rect x="11.5" y="10.5" width="11" height="3" rx="1.5" fill="#10B981" />
      <path
        d="M11.5 18H24.5M11.5 23H19.5"
        stroke="#18181B"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Overlapping golden-mint VND coin */}
      <circle
        cx="31"
        cy="29.5"
        r="9.5"
        fill="#34D399"
        stroke="#18181B"
        strokeWidth="1.8"
      />
      <circle cx="31" cy="29.5" r="6.8" fill="#ECFDF5" />
      {/* Crisp stylized "đ" mark */}
      <path
        d="M32.6 25.5V33.2M32.6 29.8C32.6 28.4 31.6 27.6 30.3 27.6C29 27.6 28.1 28.5 28.1 30C28.1 31.5 29 32.4 30.3 32.4C31.6 32.4 32.6 31.5 32.6 30.2M30.5 26.6H34.2"
        stroke="#065F46"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Tile 2 (Coral): Tear-off calendar page with pinned emerald check seal. */
export function CalendarPinIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-11 w-11 shrink-0", className)}
    >
      {/* Tilted warm peach back-page */}
      <rect
        x="8"
        y="9"
        width="28"
        height="27"
        rx="6.5"
        transform="rotate(5 22 22)"
        fill="#FED7AA"
      />
      {/* Main white calendar sheet */}
      <rect
        x="6.5"
        y="9"
        width="28"
        height="27"
        rx="6"
        fill="#FFFFFF"
        stroke="#18181B"
        strokeWidth="1.8"
      />
      {/* Coral top header strip */}
      <path
        d="M7.4 15C7.4 11.7 10.1 9.9 12.5 9.9H28.5C30.9 9.9 33.6 11.7 33.6 15V17H7.4V15Z"
        fill="#FB923C"
      />
      <path d="M6.5 17H34.5" stroke="#18181B" strokeWidth="1.8" />
      {/* Twin top metal rings */}
      <rect
        x="13"
        y="5.5"
        width="3.6"
        height="7.5"
        rx="1.8"
        fill="#FFF7ED"
        stroke="#18181B"
        strokeWidth="1.7"
      />
      <rect
        x="24.5"
        y="5.5"
        width="3.6"
        height="7.5"
        rx="1.8"
        fill="#FFF7ED"
        stroke="#18181B"
        strokeWidth="1.7"
      />
      {/* Minimal time-slot pills */}
      <rect x="11" y="21.5" width="7" height="3.2" rx="1.6" fill="#FFEDD5" stroke="#EA580C" strokeWidth="1.2" />
      <rect x="11" y="27.5" width="10.5" height="3.2" rx="1.6" fill="#E4E4E7" />
      {/* Confirmed emerald check sticker */}
      <circle
        cx="32.5"
        cy="30.5"
        r="7.8"
        fill="#10B981"
        stroke="#18181B"
        strokeWidth="1.8"
      />
      <path
        d="M29.2 30.6L31.4 32.8L35.8 28.4"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Tile 3 (Sky): Friendly VN.ITJobs AI Chatbot Mascot (Duotone Ink-Sticker). */
export function CopilotPrismIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-11 w-11 shrink-0", className)}
    >
      {/* Soft sky circular aura backplate */}
      <circle cx="22" cy="24.5" r="15.5" fill="#BAE6FD" />
      {/* Antenna stem + Warm Coral beacon */}
      <path d="M22 14V9.5" stroke="#18181B" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="22" cy="7.5" r="3" fill="#FB923C" stroke="#18181B" strokeWidth="1.75" />
      {/* Side ear-pods in Signal Emerald */}
      <rect
        x="5"
        y="20.5"
        width="4.5"
        height="8.5"
        rx="2.25"
        fill="#34D399"
        stroke="#18181B"
        strokeWidth="1.75"
      />
      <rect
        x="34.5"
        y="20.5"
        width="4.5"
        height="8.5"
        rx="2.25"
        fill="#34D399"
        stroke="#18181B"
        strokeWidth="1.75"
      />
      {/* Rounded bot head with subtle chat-bubble tail */}
      <path
        d="M14.5 14H29.5C32.54 14 35 16.46 35 19.5V29.5C35 32.54 32.54 35 29.5 35H19.5L14 38.5V35H14.5C11.46 35 9 32.54 9 29.5V19.5C9 16.46 11.46 14 14.5 14Z"
        fill="#FFFFFF"
        stroke="#18181B"
        strokeWidth="1.85"
        strokeLinejoin="round"
      />
      {/* Sky forehead band */}
      <path
        d="M10.5 19.2C10.5 17 12.3 15.5 14.5 15.5H29.5C31.7 15.5 33.5 17 33.5 19.2V20H10.5V19.2Z"
        fill="#38BDF8"
      />
      {/* Dark visor screen */}
      <rect x="13" y="20.5" width="18" height="10.5" rx="4.5" fill="#0F172A" />
      {/* Friendly glowing eyes */}
      <circle cx="18.3" cy="25.2" r="1.7" fill="#38BDF8" />
      <circle cx="25.7" cy="25.2" r="1.7" fill="#34D399" />
      {/* Subtle welcoming smile */}
      <path
        d="M19.8 28.1C20.5 28.9 23.5 28.9 24.2 28.1"
        stroke="#FAFAFA"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Tile 4 (Deep Slate): 3-Column ATS Kanban + Blind Scorecard seal on dark canvas. */
export function ScorecardBoardIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-11 w-11 shrink-0", className)}
    >
      {/* Subtle dark-elevated frame */}
      <rect
        x="4.5"
        y="7.5"
        width="31"
        height="27"
        rx="6.5"
        fill="#1E293B"
        stroke="#64748B"
        strokeWidth="1.6"
      />
      {/* 3 mini-ATS columns */}
      <rect x="8.5" y="12" width="6.5" height="18" rx="2.2" fill="#064E3B" stroke="#34D399" strokeWidth="1.4" />
      <rect x="17" y="12" width="6.5" height="13.5" rx="2.2" fill="#0C4A6E" stroke="#38BDF8" strokeWidth="1.4" />
      <rect x="25.5" y="12" width="6.5" height="10" rx="2.2" fill="#431407" stroke="#FB923C" strokeWidth="1.4" />
      {/* Floating amber blind-scorecard badge */}
      <circle
        cx="32"
        cy="30"
        r="8.5"
        fill="#FBBF24"
        stroke="#0F172A"
        strokeWidth="2"
      />
      <path
        d="M32 25.4L33.4 28.2L36.5 28.7L34.2 30.8L34.8 33.9L32 32.4L29.2 33.9L29.8 30.8L27.5 28.7L30.6 28.2L32 25.4Z"
        fill="#0F172A"
      />
    </svg>
  );
}

/** Hero Top-Right Sticker: Coral SLA Stopwatch Stamp (replaces Lucide Zap). */
export function SlaPulseStampIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-7 w-7 shrink-0", className)}
    >
      {/* Offset warm peach circle */}
      <circle cx="17.5" cy="18.5" r="10" fill="#FDBA74" />
      {/* Top stopwatch crown */}
      <path
        d="M12.5 4.5H18.5M15.5 4.5V7.5"
        stroke="#18181B"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M22.5 8.5L24.5 6.8"
        stroke="#EA580C"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Main dial */}
      <circle
        cx="15.5"
        cy="17.5"
        r="9.8"
        fill="#FFFFFF"
        stroke="#18181B"
        strokeWidth="1.8"
      />
      {/* Highlighted fast-response quadrant */}
      <path d="M15.5 17.5V10.5A7 7 0 0 1 22.5 17.5H15.5Z" fill="#FFEDD5" />
      {/* Speed hand */}
      <path
        d="M15.5 17.5L20 13.5"
        stroke="#EA580C"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="15.5" cy="17.5" r="2" fill="#18181B" />
    </svg>
  );
}

/** Hero Bottom-Left Sticker: Tri-tone Fit Gauge with Needle (replaces Gauge + Sparkles). */
export function FitGaugeDialIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-9 w-9 shrink-0", className)}
    >
      {/* Soft sky badge surface */}
      <rect
        x="3"
        y="4"
        width="30"
        height="28"
        rx="9"
        fill="#E0F2FE"
        stroke="#18181B"
        strokeWidth="1.7"
      />
      {/* Tri-tone semicircular gauge arcs */}
      <path
        d="M9 23.5A9 9 0 0 1 13.5 15.7"
        stroke="#FB923C"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M15.2 14.9A9 9 0 0 1 21.8 15.2"
        stroke="#0284C7"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M23.5 16.4A9 9 0 0 1 27 23.5"
        stroke="#10B981"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Crisp ink needle pointing to 88% (emerald zone) */}
      <path
        d="M18 24L24.5 18.2"
        stroke="#18181B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="18" cy="24" r="2.4" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.7" />
    </svg>
  );
}

/* ========================================================================== */
/* 2. Editorial & Brand Micro-Icons (14–20px)                                 */
/* ========================================================================== */

/** Compact VN.ITJobs AI Chatbot Mark for Header "Trợ lý AI ⌘K", Drawer & buttons. */
export function CopilotCompassMark({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      {/* Antenna + Coral dot */}
      <path d="M10 6.2V4.2" stroke="#0F172A" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="10" cy="3.1" r="1.5" fill="#FB923C" stroke="#0F172A" strokeWidth="1.1" />
      {/* Bot head */}
      <rect
        x="3.2"
        y="6.2"
        width="13.6"
        height="10.4"
        rx="3.4"
        fill="#E0F2FE"
        stroke="#0284C7"
        strokeWidth="1.5"
      />
      {/* Side ears */}
      <path
        d="M2 10.2V12.6M18 10.2V12.6"
        stroke="#10B981"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Eyes + smile */}
      <circle cx="7.6" cy="10.8" r="1.15" fill="#0F172A" />
      <circle cx="12.4" cy="10.8" r="1.15" fill="#0F172A" />
      <path
        d="M8 13.7C8.6 14.3 11.4 14.3 12 13.7"
        stroke="#0284C7"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Scalloped rosette Verified Domain wax-seal (replaces generic ShieldCheck). */
export function VerifiedSealIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
    >
      <path
        d="M10 1.6L12.1 3.1L14.7 2.8L15.7 5.2L18 6.4L17.6 9L18.9 11.2L17.2 13.2L17.2 15.8L14.7 16.5L13.1 18.5L10.6 17.8L8.1 18.5L6.5 16.5L4 15.8L4 13.2L2.3 11.2L3.6 9L3.2 6.4L5.5 5.2L6.5 2.8L9.1 3.1L10 1.6Z"
        fill="#38BDF8"
        fillOpacity="0.28"
        stroke="#0284C7"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M7.2 10.3L9.1 12.2L13.2 8.1"
        stroke="#0369A1"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Tactile pointer click with radiating lines for "Chạm thử trực tiếp" pill. */
export function PlayfulTouchIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      {/* Radiating kinetic sparks */}
      <path
        d="M4.5 4.5L6.4 6.4M9.5 2.5V5M2.5 9.5H5"
        stroke="#EA580C"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Offset pastel pointer fill + crisp ink outline */}
      <path
        d="M7.8 7.5L16.8 11.2L12.6 12.6L11.2 16.8L7.8 7.5Z"
        fill="#FED7AA"
        stroke="#18181B"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ========================================================================== */
/* 3. Vietnamese Landmark & Work-Mode Quick Chip Micro-SVGs (viewBox 0 0 20 20) */
/* ========================================================================== */

/** Remote chip: Clean laptop with Sky signal waves. */
export function RemoteWaveIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      <path
        d="M7 4.2C8.7 2.9 11.3 2.9 13 4.2M8.4 6.2C9.3 5.5 10.7 5.5 11.6 6.2"
        stroke="#0284C7"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect
        x="4.5"
        y="8.5"
        width="11"
        height="7"
        rx="1.6"
        fill="#E0F2FE"
        stroke="#0369A1"
        strokeWidth="1.5"
      />
      <path d="M2.5 17H17.5" stroke="#0369A1" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** TP.HCM chip: Iconic minimalist Bitexco Financial Tower silhouette with helipad. */
export function HcmTowerIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      {/* Tapered Bitexco body */}
      <path
        d="M6.5 17.5L7.6 5.2C7.8 3.6 9.3 2.5 10.8 2.8L12.6 5.5L13.5 17.5H6.5Z"
        fill="#FED7AA"
        stroke="#C2410C"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      {/* Signature cantilevered helipad deck */}
      <path
        d="M12.6 8.2H17.2"
        stroke="#EA580C"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M12.8 10L15.4 8.4" stroke="#EA580C" strokeWidth="1.3" strokeLinecap="round" />
      {/* Base street line */}
      <path d="M3.5 17.5H16.5" stroke="#C2410C" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

/** Hà Nội chip: Iconic minimalist Tháp Rùa (Hoàn Kiếm) 3-tier pavilion over ripples. */
export function HanoiTowerIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-4 w-4 shrink-0", className)}
    >
      {/* Top curved roof */}
      <path
        d="M6.2 6.8L10 3.5L13.8 6.8H6.2Z"
        fill="#A7F3D0"
        stroke="#047857"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Middle tier */}
      <rect
        x="6.8"
        y="6.8"
        width="6.4"
        height="3.6"
        fill="#ECFDF5"
        stroke="#047857"
        strokeWidth="1.35"
      />
      {/* Base arch tier */}
      <path
        d="M5 10.4H15V15H5V10.4Z"
        fill="#A7F3D0"
        stroke="#047857"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8.7 15V12.4C8.7 11.8 9.2 11.4 10 11.4C10.8 11.4 11.3 11.8 11.3 12.4V15" stroke="#047857" strokeWidth="1.3" />
      {/* Lake ripples */}
      <path
        d="M3.2 17.3C5.2 16.5 7.2 18 9.8 17.2C12.3 16.4 14.5 18 16.8 17.2"
        stroke="#059669"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ========================================================================== */
/* 4. Duotone Trust & Feature Micro-Icons (Marquee Row 2 & Auth Stream)       */
/* ========================================================================== */

export function DuotoneSalaryMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <circle cx="10" cy="10" r="7.5" fill="#D1FAE5" stroke="#059669" strokeWidth="1.5" />
      <path d="M11.6 6.6V13.4M11.6 10.3C11.6 9.1 10.7 8.4 9.5 8.4C8.3 8.4 7.5 9.2 7.5 10.5C7.5 11.8 8.3 12.6 9.5 12.6C10.7 12.6 11.6 11.8 11.6 10.6M9.6 7.5H13" stroke="#065F46" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

export function DuotoneDnsMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <circle cx="10" cy="10" r="7.2" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
      <ellipse cx="10" cy="10" rx="3.4" ry="7.2" stroke="#0284C7" strokeWidth="1.3" />
      <path d="M3.2 10H16.8" stroke="#0284C7" strokeWidth="1.3" />
    </svg>
  );
}

export function DuotoneSlaMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <path d="M8 2.5H12M10 2.5V4.5" stroke="#D97706" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="11.2" r="6.3" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5" />
      <path d="M10 11.2L13 8.6" stroke="#B45309" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function DuotoneKanbanMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <rect x="2.8" y="3.5" width="4" height="13" rx="1.2" fill="#FED7AA" stroke="#EA580C" strokeWidth="1.35" />
      <rect x="8" y="3.5" width="4" height="9.5" rx="1.2" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1.35" />
      <rect x="13.2" y="3.5" width="4" height="6.8" rx="1.2" fill="#A7F3D0" stroke="#059669" strokeWidth="1.35" />
    </svg>
  );
}

export function DuotoneBlindMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <path d="M2.5 10C4.6 6.8 7.2 5.4 10 5.4C12.8 5.4 15.4 6.8 17.5 10C15.4 13.2 12.8 14.6 10 14.6C7.2 14.6 4.6 13.2 2.5 10Z" fill="#FFEDD5" stroke="#EA580C" strokeWidth="1.45" />
      <circle cx="10" cy="10" r="2.2" fill="#EA580C" />
      <path d="M4 16L16 4" stroke="#9A3412" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function DuotoneChatMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <path d="M3.2 5.5C3.2 4.1 4.3 3 5.7 3H14.3C15.7 3 16.8 4.1 16.8 5.5V11.5C16.8 12.9 15.7 14 14.3 14H8.6L4.5 16.8V14H5.7C4.3 14 3.2 12.9 3.2 11.5V5.5Z" fill="#D1FAE5" stroke="#059669" strokeWidth="1.45" strokeLinejoin="round" />
      <circle cx="7.4" cy="8.5" r="1" fill="#059669" />
      <circle cx="10" cy="8.5" r="1" fill="#059669" />
      <circle cx="12.6" cy="8.5" r="1" fill="#059669" />
    </svg>
  );
}

export function DuotoneCalendarMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.45" />
      <path d="M3 8.2H17M7 2.8V5.5M13 2.8V5.5" stroke="#0284C7" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M7.6 12.4L9.2 14L12.6 10.6" stroke="#059669" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DuotoneHourglassMark({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-4 w-4 shrink-0", className)}>
      <path d="M5.5 3H14.5M5.5 17H14.5" stroke="#D97706" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M6.5 3V5.8C6.5 7.6 10 9.4 10 10C10 10.6 6.5 12.4 6.5 14.2V17H13.5V14.2C13.5 12.4 10 10.6 10 10C10 9.4 13.5 7.6 13.5 5.8V3H6.5Z" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** Official 4-color Google "G" brand mark for OAuth buttons (Sign-In & Sign-Up). */
export function GoogleLogoIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-[18px] w-[18px] shrink-0", className)}
    >
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09A6.97 6.97 0 0 1 5.48 12c0-.72.13-1.43.36-2.09V7.07H2.18A10.99 10.99 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l3.66-2.84Z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
        fill="#EA4335"
      />
    </svg>
  );
}

/** Crisp GitHub Octocat brand mark for OAuth & Profile Sync buttons. */
export function GitHubLogoIcon({ className }: CraftIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={cn("h-[18px] w-[18px] shrink-0", className)}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      />
    </svg>
  );
}

/* ========================================================================== */
/* 5. Authenticated Navigation Duotone Micro-Icons (viewBox 0 0 20 20)        */
/* ========================================================================== */

/* --- Candidate Navigation Icons --- */

/** Candidate: Hồ sơ IT (Emerald/Sky ID profile badge). */
export function NavProfileCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="2.5" y="3.2" width="15" height="13.6" rx="3.2" fill="#D1FAE5" stroke="#18181B" strokeWidth="1.5" />
      <circle cx="7.4" cy="8.4" r="2.1" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.4" />
      <path d="M4.6 13.8C5.1 12.2 6.1 11.5 7.4 11.5C8.7 11.5 9.7 12.2 10.2 13.8" stroke="#18181B" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M11.6 7.8H15M11.6 10.8H14.2" stroke="#059669" strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  );
}

/** Candidate: Kho CV (Sky folder vault + crisp PDF page). */
export function NavCvVaultCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M2.5 6.2C2.5 5 3.4 4.1 4.6 4.1H8.1L9.7 5.8H15.4C16.6 5.8 17.5 6.7 17.5 7.9V14.4C17.5 15.6 16.6 16.5 15.4 16.5H4.6C3.4 16.5 2.5 15.6 2.5 14.4V6.2Z" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="6" y="8.2" width="8" height="5.4" rx="1.2" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.35" />
      <path d="M8.2 10.9H11.8" stroke="#0284C7" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Candidate: Đơn ứng tuyển (Coral briefcase + Emerald status dot). */
export function NavApplicationsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M7.2 5.8V4.4C7.2 3.6 7.8 3 8.6 3H11.4C12.2 3 12.8 3.6 12.8 4.4V5.8" stroke="#18181B" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="2.6" y="5.8" width="14.8" height="10.8" rx="2.8" fill="#FED7AA" stroke="#18181B" strokeWidth="1.5" />
      <path d="M2.8 10.3H17.2" stroke="#18181B" strokeWidth="1.4" />
      <rect x="8.3" y="8.8" width="3.4" height="3" rx="0.9" fill="#FFFFFF" stroke="#EA580C" strokeWidth="1.3" />
    </svg>
  );
}

/** Candidate: Lời mời Talent Pool (Sky envelope + Emerald wax dot). */
export function NavInvitesCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="2.5" y="4.2" width="15" height="11.6" rx="2.6" fill="#E0F2FE" stroke="#18181B" strokeWidth="1.5" />
      <path d="M3.4 5.4L10 10.6L16.6 5.4" stroke="#18181B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="15" cy="13.8" r="2.4" fill="#10B981" stroke="#18181B" strokeWidth="1.3" />
    </svg>
  );
}

/** Candidate: Việc đã lưu (Amber/Coral bookmark ribbon). */
export function NavSavedCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M5 3.6C5 2.8 5.6 2.2 6.4 2.2H13.6C14.4 2.2 15 2.8 15 3.6V17.4L10 14.1L5 17.4V3.6Z" fill="#FEF3C7" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8.2 7.5H11.8" stroke="#EA580C" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Candidate: Đánh giá công ty (Emerald/Amber speech-star duotone ink-sticker). */
export function NavReviewsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path
        d="M3 5.2C3 3.9 4.1 2.8 5.4 2.8H14.6C15.9 2.8 17 3.9 17 5.2V11.8C17 13.1 15.9 14.2 14.6 14.2H8.8L4.8 17.2V14.2H5.4C4.1 14.2 3 13.1 3 11.8V5.2Z"
        fill="#D1FAE5"
        stroke="#18181B"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M10 5.4L11 7.5L13.3 7.8L11.6 9.4L12 11.7L10 10.6L8 11.7L8.4 9.4L6.7 7.8L9 7.5L10 5.4Z"
        fill="#FBBF24"
        stroke="#18181B"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Candidate: Quyền riêng tư & Chặn công ty (Coral masked eye-shield). */
export function NavPrivacyCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M2.5 10C4.6 6.8 7.2 5.4 10 5.4C12.8 5.4 15.4 6.8 17.5 10C15.4 13.2 12.8 14.6 10 14.6C7.2 14.6 4.6 13.2 2.5 10Z" fill="#FFEDD5" stroke="#18181B" strokeWidth="1.45" />
      <circle cx="10" cy="10" r="2.2" fill="#FFFFFF" stroke="#EA580C" strokeWidth="1.4" />
      <path d="M4.2 15.8L15.8 4.2" stroke="#18181B" strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  );
}

/** Candidate: Bảo mật 2FA (Emerald security shield with check). */
export function NavSecurityCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M10 2.3L16.2 4.8V9.6C16.2 13.6 13.5 16.5 10 17.7C6.5 16.5 3.8 13.6 3.8 9.6V4.8L10 2.3Z" fill="#D1FAE5" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M7.5 10L9.2 11.7L12.7 8.2" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* --- Workspace HR Navigation Icons --- */

/** Workspace: Tổng quan (Tri-Tone 3-tile bento dashboard). */
export function NavOverviewCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="2.6" y="2.8" width="6.4" height="8" rx="2" fill="#A7F3D0" stroke="#18181B" strokeWidth="1.45" />
      <rect x="11" y="2.8" width="6.4" height="5.2" rx="1.8" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.45" />
      <rect x="11" y="10" width="6.4" height="7.2" rx="2" fill="#FED7AA" stroke="#18181B" strokeWidth="1.45" />
      <rect x="2.6" y="12.8" width="6.4" height="4.4" rx="1.6" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.45" />
    </svg>
  );
}

/** Workspace: Tin tuyển dụng (Emerald job board card + accent pin). */
export function NavJobsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M7.2 5.6V4.2C7.2 3.5 7.8 3 8.5 3H11.5C12.2 3 12.8 3.5 12.8 4.2V5.6" stroke="#18181B" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="2.6" y="5.6" width="14.8" height="11" rx="2.8" fill="#D1FAE5" stroke="#18181B" strokeWidth="1.5" />
      <path d="M6.2 10.6H13.8M6.2 13.4H10.6" stroke="#059669" strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  );
}

/** Workspace: Ứng viên / 3-Pane ATS (Tri-tone kanban columns). */
export function NavAtsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="2.5" y="3.2" width="4.2" height="13.6" rx="1.4" fill="#A7F3D0" stroke="#18181B" strokeWidth="1.4" />
      <rect x="7.9" y="3.2" width="4.2" height="10.2" rx="1.4" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.4" />
      <rect x="13.3" y="3.2" width="4.2" height="7.4" rx="1.4" fill="#FED7AA" stroke="#18181B" strokeWidth="1.4" />
    </svg>
  );
}

/** Workspace: Lịch phỏng vấn (Coral/Sky calendar with emerald tick). */
export function NavAvailabilityCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="2.8" y="4.5" width="14.4" height="12.5" rx="2.8" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.5" />
      <path d="M3.4 7.3C3.4 5.7 4.4 5.1 5.6 5.1H14.4C15.6 5.1 16.6 5.7 16.6 7.3V8.2H3.4V7.3Z" fill="#FED7AA" />
      <path d="M2.8 8.2H17.2M6.8 2.8V5.5M13.2 2.8V5.5" stroke="#18181B" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M7.5 12.4L9.2 14.1L12.7 10.6" stroke="#059669" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Workspace: Talent Pool (Sky search lens + candidate bust). */
export function NavTalentPoolCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <circle cx="9.2" cy="9.2" r="6" fill="#E0F2FE" stroke="#18181B" strokeWidth="1.5" />
      <circle cx="9.2" cy="7.8" r="1.8" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.35" />
      <path d="M6.7 12C7.2 10.8 8.1 10.3 9.2 10.3C10.3 10.3 11.2 10.8 11.7 12" stroke="#0284C7" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M13.8 13.8L17.2 17.2" stroke="#18181B" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Workspace: Thành viên (Coral/Sky dual member badges). */
export function NavTeamCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <circle cx="7.8" cy="7.2" r="2.7" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.45" />
      <path d="M3.2 15.6C3.7 13 5.5 11.8 7.8 11.8C10.1 11.8 11.9 13 12.4 15.6" fill="#E0F2FE" stroke="#18181B" strokeWidth="1.45" strokeLinecap="round" />
      <circle cx="14.2" cy="8.4" r="2.1" fill="#FED7AA" stroke="#18181B" strokeWidth="1.4" />
      <path d="M13.5 12.4C15.1 12.6 16.4 13.6 16.8 15.6" stroke="#EA580C" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

/** Workspace: Cài đặt doanh nghiệp (Emerald/Slate precision sliders). */
export function NavSettingsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M3.2 6.2H16.8M3.2 13.8H16.8" stroke="#18181B" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="7.4" cy="6.2" r="2.4" fill="#A7F3D0" stroke="#18181B" strokeWidth="1.45" />
      <circle cx="12.8" cy="13.8" r="2.4" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.45" />
    </svg>
  );
}

/* --- Admin Navigation Icons --- */

/** Admin: Tổng quan quản trị (Sky/Emerald shield console). */
export function NavAdminConsoleCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M10 2.3L16.3 4.8V9.7C16.3 13.6 13.6 16.5 10 17.7C6.4 16.5 3.7 13.6 3.7 9.7V4.8L10 2.3Z" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="7" y="7.5" width="6" height="4.8" rx="1.2" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.35" />
      <circle cx="10" cy="9.9" r="1" fill="#10B981" />
    </svg>
  );
}

/** Admin & Org switcher: Duyệt Công ty (Sky tower building + accent roof). */
export function NavOrgModerationCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="3.2" y="3.2" width="9.4" height="13.8" rx="2" fill="#E0F2FE" stroke="#18181B" strokeWidth="1.5" />
      <path d="M12.6 8.2H15.6C16.4 8.2 17 8.8 17 9.6V17H12.6V8.2Z" fill="#A7F3D0" stroke="#18181B" strokeWidth="1.45" strokeLinejoin="round" />
      <path d="M6.2 6.8H9.6M6.2 10H9.6M6.2 13.2H8.4" stroke="#0284C7" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

/** Admin: Duyệt Tin tuyển dụng (Coral moderation checklist). */
export function NavJobModerationCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="3.4" y="3.6" width="13.2" height="13.8" rx="2.6" fill="#FFEDD5" stroke="#18181B" strokeWidth="1.5" />
      <rect x="7.2" y="2.2" width="5.6" height="2.8" rx="1.2" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.35" />
      <path d="M6.8 10.4L8.6 12.2L12.8 8" stroke="#EA580C" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Admin: Kỹ năng IT (Emerald/Sky tech tag). */
export function NavSkillsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M3.2 9.4V4.5C3.2 3.8 3.8 3.2 4.5 3.2H9.4L16.6 10.4C17.1 10.9 17.1 11.8 16.6 12.3L12.3 16.6C11.8 17.1 10.9 17.1 10.4 16.6L3.2 9.4Z" fill="#D1FAE5" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="6.8" cy="6.8" r="1.4" fill="#FFFFFF" stroke="#059669" strokeWidth="1.35" />
    </svg>
  );
}

/** Admin: Báo cáo vi phạm (Coral/Amber alert flag). */
export function NavReportsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <path d="M4.6 3V17.2" stroke="#18181B" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M4.6 3.8H14.8C15.5 3.8 15.9 4.6 15.4 5.2L13.5 7.6L15.4 10C15.9 10.6 15.5 11.4 14.8 11.4H4.6V3.8Z" fill="#FED7AA" stroke="#18181B" strokeWidth="1.45" strokeLinejoin="round" />
      <circle cx="9.2" cy="7.6" r="1.2" fill="#EA580C" />
    </svg>
  );
}

/** Admin: Nhật ký kiểm toán (Sky ledger scroll). */
export function NavAuditLogsCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <rect x="3.5" y="2.8" width="13" height="14.4" rx="2.6" fill="#E0F2FE" stroke="#18181B" strokeWidth="1.5" />
      <path d="M6.6 6.8H13.4M6.6 10H13.4M6.6 13.2H10.6" stroke="#0284C7" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Admin: Quản lý người dùng (Duotone Ink-Sticker Sky/Emerald dual user accounts). */
export function NavUsersCraftIcon({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className={cn("h-[18px] w-[18px] shrink-0", className)}>
      <circle cx="9.5" cy="8.2" r="3.4" fill="#BAE6FD" stroke="#18181B" strokeWidth="1.75" />
      <path
        d="M3.4 19.2C4 15.8 6.4 14.1 9.5 14.1C12.6 14.1 15 15.8 15.6 19.2"
        fill="#E0F2FE"
        stroke="#18181B"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.8" cy="9.4" r="2.5" fill="#A7F3D0" stroke="#18181B" strokeWidth="1.65" />
      <path
        d="M15.8 14.6C18.1 14.9 19.9 16.3 20.6 19.2"
        stroke="#059669"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ========================================================================== */
/* 6. Authenticated Dashboard KPI Spot Stickers (viewBox 0 0 36 36)           */
/* ========================================================================== */

/** Candidate KPI: Profile Completeness Sticker. */
export function KpiProfileSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="5" y="5" width="24" height="26" rx="6" transform="rotate(-5 17 18)" fill="#A7F3D0" />
      <rect x="6" y="4.5" width="23" height="26" rx="5.5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <circle cx="14" cy="13.2" r="3.4" fill="#ECFDF5" stroke="#18181B" strokeWidth="1.6" />
      <path d="M10.5 21.5H24.5M10.5 25.5H19" stroke="#18181B" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="27.5" cy="25.5" r="5.5" fill="#10B981" stroke="#18181B" strokeWidth="1.65" />
      <path d="M25.2 25.6L26.8 27.2L30 24" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Candidate KPI: Multi-CV Vault Sticker. */
export function KpiCvVaultSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="7" y="5" width="22" height="24" rx="5.5" transform="rotate(5 18 17)" fill="#BAE6FD" />
      <path d="M4.5 11.2C4.5 9.4 5.9 8 7.7 8H14L16.5 10.6H28.3C30.1 10.6 31.5 12 31.5 13.8V26.3C31.5 28.1 30.1 29.5 28.3 29.5H7.7C5.9 29.5 4.5 28.1 4.5 26.3V11.2Z" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" strokeLinejoin="round" />
      <rect x="9.5" y="14.5" width="17" height="10.5" rx="2.5" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
      <path d="M13 18.4H23M13 21.6H19" stroke="#0369A1" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Candidate KPI: Active Applications Sticker. */
export function KpiApplicationsSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="6" y="8" width="25" height="21" rx="6" transform="rotate(-4 18 18)" fill="#FED7AA" />
      <path d="M13 10.5V8.2C13 6.9 14 5.8 15.4 5.8H20.6C22 5.8 23 6.9 23 8.2V10.5" stroke="#18181B" strokeWidth="1.75" strokeLinecap="round" />
      <rect x="5" y="10.5" width="26" height="19" rx="5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <path d="M5.5 18.2H30.5" stroke="#18181B" strokeWidth="1.6" />
      <rect x="14.5" y="15.6" width="7" height="5.2" rx="1.6" fill="#FB923C" stroke="#18181B" strokeWidth="1.5" />
    </svg>
  );
}

/** Candidate KPI: Talent Pool Invites Sticker. */
export function KpiInvitesSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="5" y="8" width="26" height="20" rx="5.5" transform="rotate(4 18 18)" fill="#BAE6FD" />
      <rect x="4.5" y="8.5" width="26" height="19.5" rx="5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <path d="M6.2 10.6L17.5 19.2L28.8 10.6" stroke="#18181B" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="27.5" cy="24.5" r="5.5" fill="#38BDF8" stroke="#18181B" strokeWidth="1.65" />
      <path d="M25.3 24.6L26.8 26.1L29.8 23.1" stroke="#FFFFFF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Candidate KPI: Saved Jobs Sticker. */
export function KpiSavedSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="9" y="5" width="19" height="25" rx="5" transform="rotate(-6 18 17)" fill="#FEF3C7" />
      <path d="M9.5 6.5C9.5 5.1 10.6 4 12 4H24C25.4 4 26.5 5.1 26.5 6.5V31L18 25.4L9.5 31V6.5Z" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M14 11.5H22M14 16H19.5" stroke="#EA580C" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Workspace & Admin KPI: Active Jobs Broadcast Sticker (Emerald). */
export function KpiActiveJobsSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="5" y="7" width="25" height="22" rx="6" transform="rotate(-5 17 18)" fill="#A7F3D0" />
      <rect x="5.5" y="6.5" width="25" height="22" rx="5.5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <rect x="9.5" y="11" width="11" height="3.2" rx="1.6" fill="#10B981" />
      <path d="M9.5 18.2H25.5M9.5 22.8H20" stroke="#18181B" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="27.5" cy="11.5" r="4.5" fill="#34D399" stroke="#18181B" strokeWidth="1.6" />
    </svg>
  );
}

/** Workspace KPI: 30-Day Publish Velocity Sticker (Coral). */
export function KpiPublishVelocitySticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="6" y="7" width="24" height="22" rx="6" transform="rotate(5 18 18)" fill="#FED7AA" />
      <rect x="5.5" y="8" width="24" height="21.5" rx="5.5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <path d="M6.4 13C6.4 10.4 8.2 9 10.6 9H24.4C26.8 9 28.6 10.4 28.6 13V14.5H6.4V13Z" fill="#FB923C" />
      <path d="M5.5 14.5H29.5M12 5.2V10M23 5.2V10" stroke="#18181B" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M11 23.2L15.2 19.4L18.4 22L24 17.5" stroke="#EA580C" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Workspace KPI: Talent Pool Radar Sticker (Sky). */
export function KpiTalentRadarSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <circle cx="17" cy="17" r="12" fill="#BAE6FD" />
      <circle cx="16.5" cy="16.5" r="10.5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <circle cx="16.5" cy="13.8" r="3" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.6" />
      <path d="M11.8 21.8C12.7 19.6 14.3 18.6 16.5 18.6C18.7 18.6 20.3 19.6 21.2 21.8" stroke="#0284C7" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M24.2 24.2L30.5 30.5" stroke="#18181B" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Admin KPI: Pending Orgs Moderation Sticker (Coral/Sky). */
export function KpiPendingOrgsSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="6" y="6" width="18" height="24" rx="4.5" transform="rotate(-4 15 18)" fill="#FED7AA" />
      <rect x="6.5" y="5.5" width="18.5" height="25" rx="4.2" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <path d="M11.5 11.5H20M11.5 16.5H20M11.5 21.5H16.5" stroke="#EA580C" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="27" cy="25" r="6" fill="#FB923C" stroke="#18181B" strokeWidth="1.7" />
      <path d="M27 22V25.2L29.2 26.5" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Admin KPI: Pending Jobs Moderation Sticker (Coral/Amber). */
export function KpiPendingJobsSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="7" y="6" width="22" height="24" rx="5.5" transform="rotate(4 18 18)" fill="#FEF3C7" />
      <rect x="6.5" y="6.5" width="22" height="24" rx="5" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <rect x="13" y="4" width="9" height="4.5" rx="2" fill="#FED7AA" stroke="#18181B" strokeWidth="1.6" />
      <path d="M11.5 14.5H23.5M11.5 19.5H19" stroke="#18181B" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="27" cy="25.5" r="5.5" fill="#FBBF24" stroke="#18181B" strokeWidth="1.65" />
      <path d="M27 23V26M27 28H27.01" stroke="#18181B" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Admin KPI: Verified Organizations Sticker (Sky). */
export function KpiVerifiedOrgsSticker({ className }: CraftIconProps) {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" focusable="false" className={cn("h-9 w-9 shrink-0", className)}>
      <rect x="6" y="6" width="18" height="24" rx="4.5" transform="rotate(-4 15 18)" fill="#BAE6FD" />
      <rect x="6.5" y="5.5" width="18.5" height="25" rx="4.2" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.75" />
      <path d="M11.5 11.5H20M11.5 16.5H20M11.5 21.5H16.5" stroke="#0284C7" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="27" cy="25" r="6" fill="#0284C7" stroke="#18181B" strokeWidth="1.7" />
      <path d="M24.6 25.1L26.3 26.8L29.6 23.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
