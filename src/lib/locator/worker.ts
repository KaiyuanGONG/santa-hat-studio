import { detectHead } from './detect';

self.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
  self.postMessage(detectHead(data));
};
