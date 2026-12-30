import type { Mark } from "@/connection/api";
import { useDocument } from "@/features/video/video";
import { cn } from "@/lib/utils";

const HEAD = 0.42;

/** An arrow's head at its last point, as long as `size`, in canvas pixels. */
function headOf(
  [fromX, fromY]: [number, number],
  [toX, toY]: [number, number],
  size: number,
): string {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  const wing = (turn: number) =>
    `${toX - size * Math.cos(angle + turn)},${toY - size * Math.sin(angle + turn)}`;
  return `${wing(HEAD)} ${toX},${toY} ${wing(-HEAD)}`;
}

function Drawn({
  mark: { shape, points },
  width,
  height,
}: {
  mark: Mark;
  width: number;
  height: number;
}) {
  const at = points.map(([x, y]): [number, number] => [x * width, y * height]);
  if (at.length < 2) {
    return null;
  }
  const across = at.map(([x]) => x);
  const down = at.map(([, y]) => y);
  const left = Math.min(...across);
  const top = Math.min(...down);
  const wide = Math.max(...across) - left;
  const tall = Math.max(...down) - top;
  switch (shape) {
    case "box":
      return <rect x={left} y={top} width={wide} height={tall} />;
    case "circle":
      return (
        <ellipse
          cx={left + wide / 2}
          cy={top + tall / 2}
          rx={wide / 2}
          ry={tall / 2}
        />
      );
    case "arrow":
      return (
        <>
          <line
            x1={at[0][0]}
            y1={at[0][1]}
            x2={at.at(-1)![0]}
            y2={at.at(-1)![1]}
          />
          <polyline points={headOf(at[0], at.at(-1)!, height / 5)} />
        </>
      );
    case "note":
      return null;
    default:
      return <polyline points={at.map((point) => point.join(",")).join(" ")} />;
  }
}

/**
 * What was drawn on a frame, small and in the frame's own shape, or lines of writing where there are only notes.
 * `className` gives it a height.
 */
export function MarksThumb({
  marks,
  className,
}: {
  marks: Mark[];
  className?: string;
}) {
  const { width, height } = useDocument().canvas;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={marks.length === 1 ? "1 mark" : `${marks.length} marks`}
      className={cn(
        "block shrink-0 border border-line-control bg-canvas fill-none stroke-mark stroke-[1.5] *:[vector-effect:non-scaling-stroke]",
        className,
      )}
    >
      {marks.every(({ shape }) => shape === "note") ? (
        <path
          d={[0.34, 0.5, 0.66]
            .map(
              (down, index) =>
                `M${width * 0.28} ${height * down}h${width * (index === 2 ? 0.24 : 0.44)}`,
            )
            .join("")}
        />
      ) : (
        marks.map((mark, index) => (
          <Drawn key={index} mark={mark} width={width} height={height} />
        ))
      )}
    </svg>
  );
}
