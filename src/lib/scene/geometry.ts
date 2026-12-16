export type Point = { x: number; y: number };

export type PathGeometry =
  | { kind: "polyline"; points: Point[] }
  | { kind: "quadratic"; start: Point; control: Point; end: Point }
  | { kind: "cubic"; start: Point; control1: Point; control2: Point; end: Point };

export type Bounds = { x: number; y: number; width: number; height: number };

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function roundPoint(point: Point, digits = 2): Point {
  const factor = 10 ** digits;
  return {
    x: Math.round(point.x * factor) / factor,
    y: Math.round(point.y * factor) / factor,
  };
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function formatPoint(point: Point): string {
  return `${formatNumber(point.x)} ${formatNumber(point.y)}`;
}

export function geometryToPath(geometry: PathGeometry): string {
  switch (geometry.kind) {
    case "polyline": {
      if (geometry.points.length === 0) return "";
      const [first, ...rest] = geometry.points;
      return `M ${formatPoint(first)}${rest.map((point) => ` L ${formatPoint(point)}`).join("")}`;
    }
    case "quadratic":
      return `M ${formatPoint(geometry.start)} Q ${formatPoint(geometry.control)} ${formatPoint(geometry.end)}`;
    case "cubic":
      return `M ${formatPoint(geometry.start)} C ${formatPoint(geometry.control1)} ${formatPoint(geometry.control2)} ${formatPoint(geometry.end)}`;
  }
}

export function reverseGeometry(geometry: PathGeometry): PathGeometry {
  switch (geometry.kind) {
    case "polyline":
      return { kind: "polyline", points: [...geometry.points].reverse() };
    case "quadratic":
      return {
        kind: "quadratic",
        start: geometry.end,
        control: geometry.control,
        end: geometry.start,
      };
    case "cubic":
      return {
        kind: "cubic",
        start: geometry.end,
        control1: geometry.control2,
        control2: geometry.control1,
        end: geometry.start,
      };
  }
}

function pointOnPolyline(points: Point[], progress: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0] };

  const lengths: number[] = [];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const dx = points[index].x - points[index - 1].x;
    const dy = points[index].y - points[index - 1].y;
    const length = Math.hypot(dx, dy);
    lengths.push(length);
    total += length;
  }

  if (total === 0) return { ...points[0] };

  let remaining = clamp01(progress) * total;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length || index === lengths.length - 1) {
      const t = length === 0 ? 0 : clamp01(remaining / length);
      return {
        x: points[index].x + (points[index + 1].x - points[index].x) * t,
        y: points[index].y + (points[index + 1].y - points[index].y) * t,
      };
    }
    remaining -= length;
  }
  return { ...points[points.length - 1] };
}

function quadraticPoint(start: Point, control: Point, end: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  };
}

function cubicPoint(
  start: Point,
  control1: Point,
  control2: Point,
  end: Point,
  t: number,
): Point {
  const u = 1 - t;
  return {
    x:
      u * u * u * start.x +
      3 * u * u * t * control1.x +
      3 * u * t * t * control2.x +
      t * t * t * end.x,
    y:
      u * u * u * start.y +
      3 * u * u * t * control1.y +
      3 * u * t * t * control2.y +
      t * t * t * end.y,
  };
}

/** Returns a point at `progress` (0..1) along the path. */
export function pointOnGeometry(geometry: PathGeometry, progress: number): Point {
  const t = clamp01(progress);
  switch (geometry.kind) {
    case "polyline":
      return roundPoint(pointOnPolyline(geometry.points, t), 6);
    case "quadratic":
      return roundPoint(
        quadraticPoint(geometry.start, geometry.control, geometry.end, t),
        6,
      );
    case "cubic":
      return roundPoint(
        cubicPoint(geometry.start, geometry.control1, geometry.control2, geometry.end, t),
        6,
      );
  }
}

export function midpointOnGeometry(geometry: PathGeometry): Point {
  return pointOnGeometry(geometry, 0.5);
}

/** Includes control points so camera fitting and bounds keep arcs visible. */
export function geometryControlPoints(geometry: PathGeometry): Point[] {
  switch (geometry.kind) {
    case "polyline":
      return geometry.points;
    case "quadratic":
      return [geometry.start, geometry.control, geometry.end];
    case "cubic":
      return [geometry.start, geometry.control1, geometry.control2, geometry.end];
  }
}

export function boundsFromPoints(points: Point[], padding = 0): Bounds {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

export function unionBounds(rects: Bounds[]): Bounds {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function expandBounds(bounds: Bounds, padding: number): Bounds {
  return {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2,
  };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
