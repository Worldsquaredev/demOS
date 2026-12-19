/**
 * "The network is us": an illustration of phones and computers linked to
 * one another, with devices fading in and out and no device at the centre.
 * It is a drawing, not a display of real activity: there is no telemetry
 * behind it. Motion is CSS only and stops under prefers-reduced-motion,
 * leaving every device and link visible.
 */
type Kind = 'phone' | 'computer';
const NODES: Array<{ x: number; y: number; kind: Kind; tone: string; delay: number }> = [
  { x: 60, y: 62, kind: 'phone', tone: 'violet', delay: 0 },
  { x: 150, y: 168, kind: 'computer', tone: 'blue', delay: -5 },
  { x: 246, y: 56, kind: 'phone', tone: 'teal', delay: -9 },
  { x: 322, y: 150, kind: 'phone', tone: 'amber', delay: -2 },
  { x: 414, y: 58, kind: 'computer', tone: 'violet', delay: -11 },
  { x: 496, y: 166, kind: 'phone', tone: 'coral', delay: -7 },
  { x: 582, y: 78, kind: 'phone', tone: 'blue', delay: -4 },
  { x: 64, y: 206, kind: 'phone', tone: 'teal', delay: -13 },
  { x: 404, y: 214, kind: 'computer', tone: 'amber', delay: -8 },
  { x: 584, y: 210, kind: 'phone', tone: 'violet', delay: -1 },
];
const LINKS: Array<[number, number]> = [
  [0, 1], [0, 2], [1, 3], [2, 3], [2, 4], [3, 5], [4, 5], [4, 6], [5, 6], [1, 7], [3, 8], [5, 8], [5, 9], [6, 9], [7, 1],
];

function Device({ kind }: { kind: Kind }) {
  return kind === 'phone' ? (
    <>
      <rect x={-9} y={-15} width={18} height={30} rx={4} className="net-body" />
      <line x1={-3} y1={10} x2={3} y2={10} className="net-detail" />
    </>
  ) : (
    <>
      <rect x={-17} y={-13} width={34} height={22} rx={3} className="net-body" />
      <line x1={-22} y1={13} x2={22} y2={13} className="net-detail" />
    </>
  );
}

export function NetworkVisual() {
  return (
    <figure className="net-figure">
      <svg
        viewBox="0 0 640 264" className="net-svg" role="img"
        aria-label="Illustration: ten phones and computers, each linked to a few others. Devices fade in and out as they join and leave, and no single device sits at the centre."
      >
        <g>
          {LINKS.map(([a, b], i) => (
            <line
              key={i} className="net-link" style={{ animationDelay: `${-(i * 1.3)}s` }}
              x1={NODES[a].x} y1={NODES[a].y} x2={NODES[b].x} y2={NODES[b].y}
            />
          ))}
        </g>
        {NODES.map((n, i) => (
          <g key={i} transform={`translate(${n.x} ${n.y})`}>
            <g className={`net-node net-${n.tone}`} style={{ animationDelay: `${n.delay}s` }}>
              <circle r={26} className="net-glow" />
              <Device kind={n.kind} />
            </g>
          </g>
        ))}
      </svg>
      <figcaption className="muted net-caption">An illustration, not live network activity.</figcaption>
    </figure>
  );
}
