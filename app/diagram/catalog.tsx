import {
  ArrowUpRight,
  Axis3D,
  ChartArea,
  ChartColumn,
  ChartLine,
  ChartNoAxesCombined,
  ChartPie,
  ChartScatter,
  Circle,
  Diamond,
  Grid3X3,
  Hand,
  Image as ImageIcon,
  MousePointer2,
  PenLine,
  Pentagon,
  RectangleHorizontal,
  Shapes,
  Spline,
  Square,
  SquareDashedMousePointer,
  Triangle,
  Type,
} from "lucide-react";
import { ALL_SHAPES, SHAPE_MAP, shapePath } from "./shapes";
import type { DiagramElement, DiagramTool, PlotSettings } from "./types";

type Info = { name: string; key?: string; hint?: string };
export const TOOL_INFO: Partial<Record<DiagramTool, Info>> = {
  ...Object.fromEntries(
    ALL_SHAPES.map((shape) => [`shape:${shape.id}`, { name: shape.label }]),
  ),
  select: {
    name: "Chọn",
    key: "V",
    hint: "Kéo để chọn vùng · Giữ Shift để chọn thêm",
  },
  hand: {
    name: "Di chuyển",
    key: "H",
    hint: "Kéo để di chuyển trang · Ctrl hoặc ⌘ + cuộn để thu phóng",
  },
  point: { name: "Điểm", key: "D", hint: "Bấm để đặt một điểm" },
  line: { name: "Đoạn thẳng", key: "L" },
  arrow: { name: "Mũi tên", key: "A" },
  curve: { name: "Đường cong", key: "C" },
  "curved-arrow": { name: "Mũi tên cong" },
  freehand: { name: "Bút vẽ", key: "P", hint: "Kéo để vẽ tự do" },
  polyline: {
    name: "Đa giác",
    hint: "Bấm để thêm đỉnh · Nháy đúp hoặc Enter để kết thúc",
  },
  polycurve: {
    name: "Đa giác cong",
    hint: "Bấm để thêm đỉnh · Nháy đúp hoặc Enter để kết thúc",
  },
  "shape:rectangle": { name: "Hình chữ nhật", key: "R" },
  "shape:circle": { name: "Hình tròn", key: "O" },
  "shape:ellipse": { name: "Elip", key: "E" },
  tangent: {
    name: "Tiếp tuyến",
    hint: "Kéo từ điểm tới đường cong · Giữ Shift để lấy mọi tiếp tuyến",
  },
  perpendicular: {
    name: "Đường vuông góc",
    hint: "Kéo từ điểm đến đường thẳng cần dựng vuông góc",
  },
  "angle-bisector": {
    name: "Đường phân giác",
    hint: "Kéo từ giao điểm vào góc cần chia đôi",
  },
  "point-reflection": {
    name: "Điểm đối xứng",
    hint: "Kéo từ điểm cần lấy đối xứng đến trục đối xứng",
  },
  "plain-text": { name: "Văn bản", key: "T", hint: "Bấm để chèn văn bản" },
  text: { name: "Công thức", key: "M", hint: "Bấm để nhập công thức toán học" },
  "boxed-text": { name: "Khung chữ", hint: "Bấm để chèn văn bản trong khung" },
  image: { name: "Hình ảnh" },
  plot: { name: "Đồ thị" },
};

export const toolShortcuts = new Map(
  Object.entries(TOOL_INFO).flatMap(([id, info]) =>
    info?.key ? [[info.key.toLowerCase(), id as DiagramTool] as const] : [],
  ),
);

export const PLOTS = {
  function: { name: "Hàm số", icon: ChartNoAxesCombined },
  parametric: { name: "Đường tham số", icon: Spline },
  surface: { name: "Mặt 3D", icon: Axis3D },
  scatter: { name: "Phân tán", icon: ChartScatter },
  line: { name: "Biểu đồ đường", icon: ChartLine },
  area: { name: "Biểu đồ miền", icon: ChartArea },
  bar: { name: "Biểu đồ cột", icon: ChartColumn },
  pie: { name: "Biểu đồ tròn", icon: ChartPie },
} satisfies Record<
  PlotSettings["kind"],
  { name: string; icon: typeof ChartLine }
>;

export function elementTool(e: DiagramElement): DiagramTool {
  const shape = e.shape ?? e.type;
  return e.type === "shape" || TOOL_INFO[`shape:${shape}`]
    ? `shape:${shape}`
    : (e.type as DiagramTool);
}

export function elementLabel(e: DiagramElement) {
  return (
    e.name ||
    (e.link && TOOL_INFO[e.link.kind]?.name) ||
    e.text?.trim() ||
    (e.plot && PLOTS[e.plot.kind].name) ||
    TOOL_INFO[elementTool(e)]?.name ||
    e.shape ||
    "Đối tượng"
  );
}

const icons: Partial<Record<DiagramTool, typeof Shapes>> = {
  select: MousePointer2,
  hand: Hand,
  arrow: ArrowUpRight,
  freehand: PenLine,
  "plain-text": Type,
  "shape:rectangle": RectangleHorizontal,
  "shape:square": Square,
  "shape:diamond": Diamond,
  "shape:regular-polygon": Pentagon,
  "shape:triangle": Triangle,
  "shape:circle": Circle,
  "shape:grid": Grid3X3,
  plot: ChartNoAxesCombined,
  image: ImageIcon,
};

export function ToolIcon({
  tool,
  size = 20,
}: {
  tool: DiagramTool;
  size?: number;
}) {
  const Icon = icons[tool];
  if (Icon) return <Icon size={size} aria-hidden strokeWidth={1.75} />;
  const dot = (cx: number, cy: number, r = 1.9) => (
    <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
  );
  const paths: Partial<Record<DiagramTool, React.ReactNode>> = {
    text: <path d="M4 20q3 2 4-4l2-9q1-6 5-3M6 10h8m0 3 6 7m0-7-6 7" />,
    point: <>{dot(12, 12, 3.2)}</>,
    line: (
      <>
        <path d="M4 20 20 4" />
        {dot(4, 20)}
        {dot(20, 4)}
      </>
    ),
    curve: (
      <>
        <path d="M3 19C4 1 20 22 21 5" />
        {dot(3, 19)}
        {dot(21, 5)}
      </>
    ),
    "curved-arrow": <path d="M3 18Q10 0 21 12M20 6l1 6-6 1" />,
    polyline: (
      <>
        <path d="M4 17 9 4 21 9 16 20Z" />
        {dot(4, 17)}
        {dot(9, 4)}
        {dot(21, 9)}
        {dot(16, 20)}
      </>
    ),
    "boxed-text": (
      <>
        <rect x={2.5} y={3} width={19} height={18} rx={3} />
        <path d="M8 9V8H16V9M12 8V16M10 16H14" />
      </>
    ),
    polycurve: <path d="M4 17C3 13 6 4 11 5S25 16 18 19 5 22 4 17Z" />,
    tangent: (
      <>
        <circle cx={15} cy={13} r={6.5} />
        <path d="M3 20 14 2" />
        {dot(3, 20)}
      </>
    ),
    perpendicular: <path d="M3 20H21M11 3V20M11 15h5v5" />,
    "angle-bisector": <path d="M3 20 11 3M3 20l18-2M3 20 19 9M7 12q4 2 5 7" />,
    "point-reflection": (
      <>
        <path d="M6 20 18 4M4 7l16 10" strokeDasharray="3 3" />
        {dot(4, 7)}
        {dot(20, 17)}
      </>
    ),
    "shape:ellipse": <ellipse cx="12" cy="12" rx="10" ry="6.5" />,
    "shape:rounded-rectangle": (
      <rect x="2" y="5" width="20" height="14" rx="5" />
    ),
    "shape:axis": <path d="M6 21V3l-3 3m3-3 3 3M3 17h18l-3-3m3 3-3 3" />,
    "shape:quadratic": <path d="M3 3Q12 38 21 3" />,
  };
  if (
    !paths[tool] &&
    tool.startsWith("shape:") &&
    Object.hasOwn(SHAPE_MAP, tool.slice(6))
  ) {
    return <ShapeIcon id={tool.slice(6)} size={size} />;
  }
  if (!paths[tool]) return <SquareDashedMousePointer size={size} />;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
    >
      {paths[tool]}
    </svg>
  );
}

export function ShapeIcon({ id, size = 32 }: { id: string; size?: number }) {
  return (
    <svg viewBox="-4 -4 108 108" width={size} height={size} aria-hidden="true">
      <path
        d={shapePath(id)}
        fill="none"
        stroke="currentColor"
        strokeWidth={size < 20 ? 7 : 4.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        fillRule="evenodd"
      />
    </svg>
  );
}
export function searchTerm(value: string) {
  return value
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/[-_\s]+/g, " ")
    .trim();
}
