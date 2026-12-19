// Re-mounts on every navigation: page content eases in while the chrome
// (header, tabs, sidebar) stays put, so moving around feels continuous.
// The animation ends with no transform, keeping position: fixed children
// anchored to the viewport. Disabled under prefers-reduced-motion.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-up motion-reduce:animate-none">{children}</div>;
}
