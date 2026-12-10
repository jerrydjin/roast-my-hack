/* eslint-disable @next/next/no-img-element */
/** GitHub avatar printed like a newspaper photo: square, grey, inked border. */
export function Avatar({ src, size = 32, className = "" }: { src?: string | null; size?: number; className?: string }) {
  const style = { width: size, height: size };
  return src ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={`newsphoto shrink-0 border-2 border-ink bg-paper-dark ${className}`}
      style={style}
    />
  ) : (
    <div className={`shrink-0 border-2 border-ink bg-paper-dark ${className}`} style={style} />
  );
}
