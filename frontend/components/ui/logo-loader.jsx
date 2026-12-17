import { useId } from "react";
import { cn } from "@/lib/utils";
import styles from "./logo-loader.module.css";

// The GigPurse G, traced from public/brand/signup/mark.webp. The ribbon crosses
// itself below the ear, so it is two shapes, each uncovered by its own pen path:
// otherwise the first pass would show bits of the second at the crossing.
// `start` and `length` are shares of the whole stroke, which keep the two pens
// moving as one.
const STROKES = [
  {
    // The ear, down through the crossing and round the bottom of the loop
    start: 0,
    length: 0.329,
    shape:
      "M57.8 28.5C59.9 39.0 67.8 44.7 74.7 52.9C79.9 58.9 98.6 66.3 104.0 58.0C103.8 55.6 102.4 53.7 100.4 52.4L131.8 49.1C132.7 51.9 133.2 55.0 133.2 58.3C133.2 59.1 133.1 59.9 133.1 60.8C132.6 66.8 131.0 71.7 127.0 76.3C116.1 88.8 90.0 89.6 75.7 83.8C70.8 81.9 63.2 77.8 59.1 74.6C56.0 72.4 53.4 69.4 50.2 67.5C40.9 62.0 31.0 54.7 31.7 44.0C31.8 42.4 30.0 35.2 29.8 33.3C29.0 24.6 30.6 9.2 37.5 3.1C41.2 4.3 56.4 14.7 59.2 17.6C58.3 22.4 56.7 23.4 57.8 28.5Z",
    pen: "M50.4 6.5C49.1 9.3 47.6 11.3 46.5 15.0C45.4 18.7 43.9 24.3 43.7 28.5C43.5 32.7 44.3 36.1 45.5 40.0C46.7 43.9 48.2 48.2 51.0 52.0C53.8 55.8 57.8 59.5 62.0 62.5C66.2 65.5 71.3 68.0 76.0 70.0C80.7 72.0 85.7 73.5 90.0 74.2C94.3 74.9 98.3 74.9 102.0 74.2C105.7 73.5 109.2 72.0 112.0 70.0C114.8 68.0 117.5 65.0 118.5 62.0C119.5 59.0 119.2 55.0 118.0 52.0C117.7 51.3 117.4 50.7 117.0 50.0",
  },
  {
    // Over the top of the loop and round the bowl to the arrow
    start: 0.3086,
    length: 0.6914,
    shape:
      "M57.8 28.5C61.2 28.2 64.7 27.0 68.1 26.2C79.7 23.7 92.7 23.6 104.2 26.3C120.4 30.2 133.2 41.1 133.2 58.3L104.0 58.0C102.9 47.1 80.4 48.1 74.7 52.9C66.8 59.5 58.8 61.9 50.2 67.5C43.8 71.7 39.0 81.6 37.0 88.9C34.1 99.2 33.3 111.6 38.2 121.5C48.8 142.7 75.4 145.2 93.9 132.6C98.1 129.7 102.6 126.5 105.0 121.9L107.4 118.7L129.5 135.5L127.1 138.7C124.4 141.1 122.3 144.4 119.6 146.9C112.9 153.6 105.1 159.0 96.4 162.7C87.5 166.4 77.7 168.0 68.1 168.0C28.7 168.1 -0.0 141.1 3.0 100.7C4.5 81.6 12.7 63.2 26.3 49.6C27.1 48.7 31.4 44.9 31.7 44.2C31.7 44.1 31.7 44.1 31.7 44.0C32.4 33.1 46.9 29.5 57.8 28.5Z",
    pen: "M119.1 58.3C119.2 56.1 118.8 53.9 118.0 52.0C116.8 49.0 114.0 46.2 111.0 44.0C108.0 41.8 104.0 40.2 100.0 39.0C96.0 37.8 91.7 36.9 87.0 36.8C82.3 36.7 77.0 37.3 72.0 38.5C67.0 39.7 61.8 41.6 57.0 44.0C52.2 46.4 47.3 49.3 43.0 53.0C38.7 56.7 34.4 61.2 31.0 66.0C27.6 70.8 24.5 76.3 22.5 82.0C20.5 87.7 19.2 94.2 18.8 100.0C18.4 105.8 18.7 111.7 20.0 117.0C21.3 122.3 23.5 127.5 26.5 132.0C29.5 136.5 33.8 140.8 38.0 144.0C42.2 147.2 47.0 149.8 52.0 151.5C57.0 153.2 62.5 154.0 68.0 154.1C73.5 154.2 79.7 153.4 85.0 152.0C90.3 150.6 95.7 148.1 100.0 145.5C104.3 142.9 108.0 139.4 111.0 136.5C114.0 133.6 116.1 130.5 118.0 128.0C119.9 125.5 121.0 123.7 122.5 121.5",
  },
];
const ARROW =
  "M105.0 121.9C102.0 122.0 99.2 123.3 96.0 123.7C88.1 124.6 74.9 123.0 70.3 115.7C71.4 113.1 82.5 97.7 84.6 97.1C85.4 96.8 92.8 98.1 94.5 98.2C101.0 98.7 109.8 98.1 116.0 95.9C126.9 91.9 130.3 85.5 138.2 79.2C143.5 80.2 155.1 87.8 158.8 91.9C158.2 95.6 156.1 98.9 154.8 102.5C152.4 109.3 151.3 118.1 151.3 125.4C151.3 130.8 151.9 136.6 153.5 141.8C154.3 144.2 157.7 149.5 157.5 151.2C157.3 153.1 144.5 167.6 142.5 169.1C133.5 167.2 128.3 155.7 127.3 147.4C127.0 144.5 127.3 141.5 127.1 138.7Z";

// Loading indicator for pages and sections. A thick pen stroke uncovers the G as
// if it were being written, then the arrowhead lands in one go. It takes the
// text colour. Inside buttons it would be too small to read: use Loader2 there.
export function LogoLoader({ size = "default", className, label = "Loading" }) {
  const id = useId();
  return (
    <span role="status" className={cn("block w-fit shrink-0 text-[#104E43] dark:text-[#FAAA1F]", size === "sm" ? "h-10" : "h-18", styles.loader, className)}>
      <svg viewBox="0 0 162 172" fill="currentColor" aria-hidden="true">
        {STROKES.map(({ start, length, shape, pen }, i) => (
          <g key={start}>
            <mask id={`${id}-${i}`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="182" height="192">
              <path className={styles.pen} style={{ "--start": `${start}px` }} d={pen} pathLength={length} fill="none" stroke="#fff" strokeWidth="37" />
            </mask>
            <path d={shape} mask={`url(#${id}-${i})`} />
          </g>
        ))}
        <path className={styles.arrow} d={ARROW} />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}
