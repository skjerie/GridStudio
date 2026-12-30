import React from "react";

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string): React.SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  className: className ? `ui-ico ${className}` : "ui-ico",
});

export const IconRefresh: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M13.5 8a5.5 5.5 0 1 1-1.55-3.83" />
    <path d="M13.5 2.5v3h-3" />
  </svg>
);

export const IconDownload: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M8 2.5v7.5" />
    <path d="M5 7.5 8 10.5l3-3" />
    <path d="M2.5 13h11" />
  </svg>
);

export const IconUpload: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M8 10.5V3" />
    <path d="M5 5.5 8 2.5l3 3" />
    <path d="M2.5 13h11" />
  </svg>
);

export const IconPanelLeft: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <path d="M6 2.5v11" />
  </svg>
);

export const IconPanelRight: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <path d="M10 2.5v11" />
  </svg>
);

export const IconMaximize: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M2.5 6V3.5a1 1 0 0 1 1-1H6" />
    <path d="M10 2.5h2.5a1 1 0 0 1 1 1V6" />
    <path d="M13.5 10v2.5a1 1 0 0 1-1 1H10" />
    <path d="M6 13.5H3.5a1 1 0 0 1-1-1V10" />
  </svg>
);

export const IconTablet: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="1.75" width="10" height="12.5" rx="1.5" />
    <path d="M7.5 12h1" />
  </svg>
);

export const IconDesktop: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2" y="2.5" width="12" height="8.5" rx="1.2" />
    <path d="M5.5 13.5h5" />
    <path d="M8 11v2.5" />
  </svg>
);

export const IconSettings: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M2 4.5h6M12.5 4.5H14M2 11.5h1.5M8 11.5h6" />
    <circle cx="10.2" cy="4.5" r="2" />
    <circle cx="5.7" cy="11.5" r="2" />
  </svg>
);

export const IconZap: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M9 1.75 3.75 8.75H8L7 14.25 12.25 7.25H8z" />
  </svg>
);

export const IconLink: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M6.5 9.5 9.5 6.5" />
    <path d="M5.5 7.5 4 9a2.5 2.5 0 0 0 3.5 3.5L9 11" />
    <path d="M10.5 8.5 12 7a2.5 2.5 0 0 0-3.5-3.5L7 5" />
  </svg>
);

export const IconHand: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M4.5 9V4.5a1 1 0 0 1 2 0V8" />
    <path d="M6.5 8V3a1 1 0 0 1 2 0v5" />
    <path d="M8.5 8V3.75a1 1 0 0 1 2 0V8" />
    <path d="M10.5 8V5.25a1 1 0 0 1 2 0V10a4 4 0 0 1-4 4H7.5a4 4 0 0 1-3.4-1.9L2.6 9.6a1 1 0 0 1 1.6-1.2L4.5 9z" />
  </svg>
);

export const IconEdit: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M11.2 2.5a1.5 1.5 0 0 1 2.1 2.1L5.4 12.5 2.5 13.5l1-2.9z" />
  </svg>
);

export const IconSliders: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    <circle cx="5.5" cy="4.5" r="1.3" fill="currentColor" />
    <circle cx="10.5" cy="8" r="1.3" fill="currentColor" />
    <circle cx="6.5" cy="11.5" r="1.3" fill="currentColor" />
  </svg>
);

export const IconRoute: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="3.5" cy="12" r="1.75" />
    <circle cx="12.5" cy="4" r="1.75" />
    <path d="M5.25 12H9a2 2 0 0 0 2-2V9a2 2 0 0 1 2-2" />
    <path d="M5 10.5V6a2 2 0 0 1 2-2h3.75" />
  </svg>
);

export const IconBoxes: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1" />
    <rect x="9" y="9" width="4.75" height="4.75" rx="1" />
    <path d="M9.5 4.5h4M11.5 2.5v4" />
  </svg>
);

export const IconTarget: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="8" cy="8" r="5" />
    <circle cx="8" cy="8" r="1.5" fill="currentColor" />
  </svg>
);

export const IconRecord: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="8" cy="8" r="4.5" fill="currentColor" stroke="none" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M8 3v10M3 8h10" />
  </svg>
);

export const IconMinus: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3.5 8h9" />
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </svg>
);

export const IconFlip: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 5.5h9.5l-2.2-2.2M13 10.5H3.5l2.2 2.2" />
  </svg>
);

export const IconSkip: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3.5 3.5 9.5 8l-6 4.5z" />
    <path d="M12 3.5v9" />
  </svg>
);

export const IconChevronLeft: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M9.5 3.5 5 8l4.5 4.5" />
  </svg>
);

export const IconChevronRight: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M6.5 3.5 11 8l-4.5 4.5" />
  </svg>
);

export const IconLayers: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M8 2.5 2.5 5.5 8 8.5l5.5-3z" />
    <path d="M2.5 8.5 8 11.5l5.5-3" />
    <path d="M2.5 11.2 8 14l5.5-2.8" />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
  </svg>
);

export const IconSearch: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="7" cy="7" r="4.25" />
    <path d="M10.2 10.2 13.5 13.5" />
  </svg>
);

export const IconGrid: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1" />
    <rect x="9" y="2.25" width="4.75" height="4.75" rx="1" />
    <rect x="2.25" y="9" width="4.75" height="4.75" rx="1" />
    <rect x="9" y="9" width="4.75" height="4.75" rx="1" />
  </svg>
);

export const IconCheck: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
);

export const IconCopy: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="5" y="5" width="8" height="8" rx="1.2" />
    <path d="M3 10.5V3.5A1.5 1.5 0 0 1 4.5 2h7" />
  </svg>
);

export const IconWifi: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M2 6a8.5 8.5 0 0 1 12 0" />
    <path d="M4.5 8.8a5 5 0 0 1 7 0" />
    <circle cx="8" cy="12" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg className={`ui-ico ${className ?? ""}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
  </svg>
);

export const IconUndo: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M5.5 3 2.5 6l3 3" />
    <path d="M2.5 6h6.5a4 4 0 0 1 0 8H6" />
  </svg>
);

export const IconRedo: React.FC<IconProps> = ({ size = 15, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="m10.5 3 3 3-3 3" />
    <path d="M13.5 6H7a4 4 0 0 0 0 8h3" />
  </svg>
);

export const IconPointer: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="m3.5 2.5 9 4.6-4 1.3-1.6 4.1z" />
  </svg>
);

export const IconLock: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </svg>
);

export const IconBulb: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M5.8 10.5a4 4 0 1 1 4.4 0v1.2H5.8z" />
    <path d="M6.5 14h3" />
  </svg>
);

export const IconFixture: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="1.5" y="5.5" width="13" height="5" rx="1.5" />
  </svg>
);

export const IconElement: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="1.5" y="5.5" width="13" height="5" rx="1.5" />
    <path d="M5.8 5.5v5M10.2 5.5v5" />
    <rect x="5.8" y="5.5" width="4.4" height="5" fill="currentColor" stroke="none" />
  </svg>
);
