// iPadOS selects a native still before HTML and animation are available.
// Device media features use the portrait dimensions, even in landscape.
const tablets = [
  [744, 1133], [768, 1024], [810, 1080], [820, 1180], [834, 1112],
  [834, 1194], [834, 1210], [1024, 1366], [1032, 1376],
] as const;

export const launchImages = tablets.flatMap(([short, long]) =>
  (["portrait", "landscape"] as const).map((orientation) => {
    const [width, height] = orientation === "portrait" ? [short, long] : [long, short];
    return {
      width, height,
      href: `/launch/ipad/${width * 2}x${height * 2}.jpg`,
      media: `(device-width: ${short}px) and (device-height: ${long}px) and (-webkit-device-pixel-ratio: 2) and (orientation: ${orientation})`,
    };
  }),
);
