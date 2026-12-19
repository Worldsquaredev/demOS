/**
 * Inline lucide icons (ISC, lucide-react 0.446.0) — path data extracted
 * verbatim from the app bundle so the landing renders the same glyphs
 * without adding a dependency to the static site.
 */
import type { ReactNode } from 'react';

type IconNode = Array<[string, Record<string, string>]>;

function mk(nodes: IconNode) {
  return function Icon({ size = 24, className }: { size?: number; className?: string }) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        {nodes.map(([tag, a], i) => {
          if (tag === 'path') return <path key={i} d={a.d} />;
          if (tag === 'circle') return <circle key={i} cx={a.cx} cy={a.cy} r={a.r} />;
          if (tag === 'rect') return <rect key={i} x={a.x} y={a.y} width={a.width} height={a.height} rx={a.rx} />;
          if (tag === 'line') return <line key={i} x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} />;
          if (tag === 'polygon') return <polygon key={i} points={a.points} />;
          if (tag === 'polyline') return <polyline key={i} points={a.points} />;
          return null;
        })}
      </svg>
    );
  };
}

export const ArrowDown = mk([['path', { d: 'M12 5v14' }], ['path', { d: 'm19 12-7 7-7-7' }]]);
export const ArrowUp = mk([['path', { d: 'M12 19V5' }], ['path', { d: 'm5 12 7-7 7 7' }]]);
export const Play = mk([['polygon', { points: '6 3 20 12 6 21 6 3' }]]);
export const Check = mk([['path', { d: 'M20 6 9 17l-5-5' }]]);
export const CheckCircle2 = mk([['circle', { cx: '12', cy: '12', r: '10' }], ['path', { d: 'm9 12 2 2 4-4' }]]);
export const MessagesSquare = mk([
  ['path', { d: 'M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z' }],
  ['path', { d: 'M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1' }],
]);
export const Sparkles = mk([
  ['path', { d: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z' }],
  ['path', { d: 'M20 3v4' }], ['path', { d: 'M22 5h-4' }], ['path', { d: 'M4 17v2' }], ['path', { d: 'M5 18H3' }],
]);
export const Eye = mk([
  ['path', { d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0' }],
  ['circle', { cx: '12', cy: '12', r: '3' }],
]);
export const HardDriveDownload = mk([
  ['path', { d: 'M12 2v8' }], ['path', { d: 'm16 6-4 4-4-4' }],
  ['rect', { width: '20', height: '8', x: '2', y: '14', rx: '2' }],
  ['path', { d: 'M6 18h.01' }], ['path', { d: 'M10 18h.01' }],
]);
export const Network = mk([
  ['rect', { x: '16', y: '16', width: '6', height: '6', rx: '1' }],
  ['rect', { x: '2', y: '16', width: '6', height: '6', rx: '1' }],
  ['rect', { x: '9', y: '2', width: '6', height: '6', rx: '1' }],
  ['path', { d: 'M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3' }], ['path', { d: 'M12 12V8' }],
]);
export const ScrollText = mk([
  ['path', { d: 'M15 12h-5' }], ['path', { d: 'M15 8h-5' }], ['path', { d: 'M19 17V5a2 2 0 0 0-2-2H4' }],
  ['path', { d: 'M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3' }],
]);
export const FileText = mk([
  ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
  ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }], ['path', { d: 'M10 9H8' }], ['path', { d: 'M16 13H8' }], ['path', { d: 'M16 17H8' }],
]);
export const Users = mk([
  ['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }], ['circle', { cx: '9', cy: '7', r: '4' }],
  ['path', { d: 'M22 21v-2a4 4 0 0 0-3-3.87' }], ['path', { d: 'M16 3.13a4 4 0 0 1 0 7.75' }],
]);
export const LineChart = mk([
  ['path', { d: 'M3 3v16a2 2 0 0 0 2 2h16' }], ['path', { d: 'm19 9-5 5-4-4-3 3' }],
]);
export const Globe2 = mk([
  ['path', { d: 'M21.54 15H17a2 2 0 0 0-2 2v4.54' }],
  ['path', { d: 'M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17' }],
  ['path', { d: 'M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05' }],
  ['circle', { cx: '12', cy: '12', r: '10' }],
]);
export const Scale = mk([
  ['path', { d: 'm16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z' }],
  ['path', { d: 'm2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z' }],
  ['path', { d: 'M7 21h10' }], ['path', { d: 'M12 3v18' }], ['path', { d: 'M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2' }],
]);
export const Clock3 = mk([
  ['circle', { cx: '12', cy: '12', r: '10' }], ['polyline', { points: '12 6 12 12 16.5 12' }],
]);
export const CircleDashed = mk([
  ['path', { d: 'M10.1 2.182a10 10 0 0 1 3.8 0' }], ['path', { d: 'M13.9 21.818a10 10 0 0 1-3.8 0' }],
  ['path', { d: 'M17.609 3.721a10 10 0 0 1 2.69 2.7' }], ['path', { d: 'M2.182 13.9a10 10 0 0 1 0-3.8' }],
  ['path', { d: 'M20.279 17.609a10 10 0 0 1-2.7 2.69' }], ['path', { d: 'M21.818 10.1a10 10 0 0 1 0 3.8' }],
  ['path', { d: 'M3.721 6.391a10 10 0 0 1 2.7-2.69' }], ['path', { d: 'M6.391 20.279a10 10 0 0 1-2.69-2.7' }],
]);
export const Plus = mk([['path', { d: 'M5 12h14' }], ['path', { d: 'M12 5v14' }]]);
export const RotateCcw = mk([['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }], ['path', { d: 'M3 3v5h5' }]]);
export const Trash2 = mk([
  ['path', { d: 'M3 6h18' }], ['path', { d: 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6' }],
  ['path', { d: 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2' }],
  ['line', { x1: '10', x2: '10', y1: '11', y2: '17' }], ['line', { x1: '14', x2: '14', y1: '11', y2: '17' }],
]);
export const HomeIcon = mk([
  ['path', { d: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8' }],
  ['path', { d: 'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }],
]);
export const GraduationCap = mk([
  ['path', { d: 'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z' }],
  ['path', { d: 'M22 10v6' }], ['path', { d: 'M6 12.5V16a6 3 0 0 0 12 0v-3.5' }],
]);
export const HeartHandshake = mk([
  ['path', { d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' }],
  ['path', { d: 'M12 5 9.04 7.96a2.17 2.17 0 0 0 0 3.08c.82.82 2.13.85 3 .07l2.07-1.9a2.82 2.82 0 0 1 3.79 0l2.96 2.66' }],
  ['path', { d: 'm18 15-2-2' }], ['path', { d: 'm15 18-2-2' }],
]);
export const Briefcase = mk([
  ['path', { d: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16' }],
  ['rect', { width: '20', height: '14', x: '2', y: '6', rx: '2' }],
]);
export const Landmark = mk([
  ['line', { x1: '3', x2: '21', y1: '22', y2: '22' }],
  ['line', { x1: '6', x2: '6', y1: '18', y2: '11' }],
  ['line', { x1: '10', x2: '10', y1: '18', y2: '11' }],
  ['line', { x1: '14', x2: '14', y1: '18', y2: '11' }],
  ['line', { x1: '18', x2: '18', y1: '18', y2: '11' }],
  ['polygon', { points: '12 2 20 7 4 7' }],
]);
export const Sun = mk([
  ['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M12 2v2' }], ['path', { d: 'M12 20v2' }],
  ['path', { d: 'm4.93 4.93 1.41 1.41' }], ['path', { d: 'm17.66 17.66 1.41 1.41' }], ['path', { d: 'M2 12h2' }],
  ['path', { d: 'M20 12h2' }], ['path', { d: 'm6.34 17.66-1.41 1.41' }], ['path', { d: 'm19.07 4.93-1.41 1.41' }],
]);
export const Moon = mk([['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]]);
export const Menu = mk([['path', { d: 'M4 12h16' }], ['path', { d: 'M4 6h16' }], ['path', { d: 'M4 18h16' }]]);
export const X = mk([['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]]);
export const ChevronDown = mk([['path', { d: 'm6 9 6 6 6-6' }]]);

/* Added for the 2026-12 website update (same lucide-react 0.446.0 path data). */
export const EyeOff = mk([['path', {d: 'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49'}], ['path', {d: 'M14.084 14.158a3 3 0 0 1-4.242-4.242'}], ['path', {d: 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143'}], ['path', {d: 'm2 2 20 20'}]]);
export const ShieldCheck = mk([['path', {d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'}], ['path', {d: 'm9 12 2 2 4-4'}]]);
export const ListChecks = mk([['path', {d: 'm3 17 2 2 4-4'}], ['path', {d: 'm3 7 2 2 4-4'}], ['path', {d: 'M13 6h8'}], ['path', {d: 'M13 12h8'}], ['path', {d: 'M13 18h8'}]]);
export const Share2 = mk([['circle', {cx: '18',cy: '5',r: '3'}], ['circle', {cx: '6',cy: '12',r: '3'}], ['circle', {cx: '18',cy: '19',r: '3'}], ['line', {x1: '8.59',x2: '15.42',y1: '13.51',y2: '17.49'}], ['line', {x1: '15.41',x2: '8.59',y1: '6.51',y2: '10.49'}]]);
export const Copy = mk([['rect', {width: '14',height: '14',x: '8',y: '8',rx: '2',ry: '2'}], ['path', {d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'}]]);
export const QrCode = mk([['rect', {width: '5',height: '5',x: '3',y: '3',rx: '1'}], ['rect', {width: '5',height: '5',x: '16',y: '3',rx: '1'}], ['rect', {width: '5',height: '5',x: '3',y: '16',rx: '1'}], ['path', {d: 'M21 16h-3a2 2 0 0 0-2 2v3'}], ['path', {d: 'M21 21v.01'}], ['path', {d: 'M12 7v3a2 2 0 0 1-2 2H7'}], ['path', {d: 'M3 12h.01'}], ['path', {d: 'M12 3h.01'}], ['path', {d: 'M12 16v.01'}], ['path', {d: 'M16 12h1'}], ['path', {d: 'M21 12v.01'}], ['path', {d: 'M12 21v-1'}]]);
export const Printer = mk([['path', {d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2'}], ['path', {d: 'M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6'}], ['rect', {x: '6',y: '14',width: '12',height: '8',rx: '1'}]]);
export const ArrowRight = mk([['path', {d: 'M5 12h14'}], ['path', {d: 'm12 5 7 7-7 7'}]]);
export const Download = mk([['path', {d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'}], ['polyline', {points: '7 10 12 15 17 10'}], ['line', {x1: '12',x2: '12',y1: '15',y2: '3'}]]);
export const Smartphone = mk([['rect', {width: '14',height: '20',x: '5',y: '2',rx: '2',ry: '2'}], ['path', {d: 'M12 18h.01'}]]);
export const Laptop = mk([['path', {d: 'M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16'}]]);
export const Monitor = mk([['rect', {width: '20',height: '14',x: '2',y: '3',rx: '2'}], ['line', {x1: '8',x2: '16',y1: '21',y2: '21'}], ['line', {x1: '12',x2: '12',y1: '17',y2: '21'}]]);
export const RefreshCw = mk([['path', {d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'}], ['path', {d: 'M21 3v5h-5'}], ['path', {d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'}], ['path', {d: 'M8 16H3v5'}]]);
