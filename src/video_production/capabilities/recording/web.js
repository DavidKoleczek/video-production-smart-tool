// What web.py runs in a tab of its own, beside the one that is recorded. That one is shared with it, as in a video call,
// which gives every picture at up to twice the page's size, and the sound. Chrome's own recorders do not: a screencast
// makes a PNG or JPEG of each picture, too slow for 60 a second in 4K, and MediaRecorder keeps to about 25 Mbit/s.

// Runs in a worker, whose timers are not slowed down in a tab that nobody sees.
async function encode() {
  const next = () => new Promise((resolve) => (onmessage = (event) => resolve(event.data)));
  const { pictures, sounds, way, shares, fps, quantizer } = await next();
  const { width, height } = way;
  const say = (kind, what) => postMessage({ kind, ...what });
  // How many repeated pictures may wait for the encoder. They take no room, but new ones wait behind them.
  const MOST_WAITING = 10;
  // When the recording starts, which every picture is a whole number of frames after.
  let first = null;
  let last = -1;
  let lastKey = -Infinity;
  let shown = null;
  // How long pictures take to come, at the least, by which the time of the next one is known.
  let behind = Infinity;
  let settling;
  let isWarm = false;
  let isOver = false;

  const encoder = new VideoEncoder({
    output(chunk) {
      if (chunk.timestamp < 0) {
        isWarm = true;
        return;
      }
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      say("picture", { frame: Math.round((chunk.timestamp * fps) / 1e6), data: bytes.toBase64() });
    },
    error: (error) => say("failed", { said: String(error) }),
  });
  encoder.configure(way);
  const even = (length) => Math.max(2, Math.round(length / 2) * 2);
  // Where the page is in a picture, which can be of it alone, or of the whole tab, as its shape tells.
  const pageIn = (picture) => {
    const { width: across, height: down } = picture.visibleRect;
    const page = width / height;
    const tab = (page * shares[1]) / shares[0];
    const isTab = Math.abs(across / down - tab) < Math.abs(across / down - page);
    const [wide, high] = isTab ? shares : [1, 1];
    return { x: 0, y: 0, width: even(across * wide), height: even(down * high) };
  };
  const put = (picture, timestamp, keyFrame) => {
    const timed = new VideoFrame(picture, { timestamp, visibleRect: pageIn(picture) });
    encoder.encode(timed, { keyFrame, avc: { quantizer } });
    timed.close();
  };
  // The first few take it a tenth of a second or more, in which the pictures of a recording would pile up.
  const gray = new VideoFrame(new Uint8Array(width * height * 1.5).fill(128), {
    format: "I420",
    codedWidth: width,
    codedHeight: height,
    timestamp: 0,
  });
  for (let index = -8; index < 0; index++) put(gray, index * 1000, index === -8);
  gray.close();
  while (!isWarm) await new Promise((resolve) => setTimeout(resolve, 2));

  const show = (picture, frame) => {
    // One that stands alone every second is where a player can jump to.
    const isKey = frame - lastKey >= fps;
    if (isKey) lastKey = frame;
    put(picture, Math.round((frame * 1e6) / fps), isKey);
    last = frame;
  };
  // An encoder that cannot keep up leaves some out once a new picture comes, and the one before is shown for longer.
  const repeatUntil = (frame) => {
    while (last < frame && encoder.encodeQueueSize < MOST_WAITING) show(shown, last + 1);
  };
  const now = () => performance.now() * 1000 - behind;
  const begin = () => {
    if (first !== null) return;
    first = now();
    show(shown, 0);
    say("began", { at: first / 1e6 });
  };
  const repeating = setInterval(() => {
    // Nothing comes while nothing changes, which is only known a while after.
    if (first !== null) repeatUntil(Math.floor(((now() - first) * fps) / 1e6) - Math.ceil(fps / 5));
  }, 50);

  const readPictures = async () => {
    const reader = pictures.getReader();
    while (true) {
      const { value: picture, done } = await reader.read();
      if (done || isOver) {
        picture?.close();
        if (!isOver) say("ended");
        return;
      }
      behind = Math.min(behind, performance.now() * 1000 - picture.timestamp);
      const frame = first === null ? -1 : Math.round(((picture.timestamp - first) * fps) / 1e6);
      const isNext = frame > last;
      if (isNext) repeatUntil(frame - 1);
      shown?.close();
      shown = picture;
      if (isNext) show(picture, frame);
      if (first !== null) continue;
      // The first can still be in the size that the page has itself, and no other comes while nothing changes.
      if (pageIn(picture).height >= height - 2) begin();
      else settling ??= setTimeout(begin, 1000);
    }
  };
  const readSounds = async () => {
    const reader = sounds.getReader();
    while (true) {
      const { value: sound, done } = await reader.read();
      if (done || isOver) {
        sound?.close();
        return;
      }
      const at = sound.timestamp / 1000;
      const count = sound.numberOfFrames;
      const side = new Float32Array(count);
      const both = new Float32Array(count * 2);
      let peak = 0;
      for (let channel = 0; channel < 2; channel++) {
        sound.copyTo(side, { planeIndex: Math.min(channel, sound.numberOfChannels - 1), format: "f32-planar" });
        for (let index = 0; index < count; index++) {
          both[index * 2 + channel] = side[index];
          peak = Math.max(peak, Math.abs(side[index]));
        }
      }
      // The first can have a time that is still to come, which is not its own.
      if (at <= performance.now()) {
        say("sound", {
          at: (performance.timeOrigin + at) / 1000,
          rate: sound.sampleRate,
          peak,
          data: new Uint8Array(both.buffer).toBase64(),
        });
      }
      sound.close();
    }
  };
  readPictures().catch((error) => say("failed", { said: String(error) }));
  if (sounds) readSounds().catch((error) => say("failed", { said: String(error) }));

  const frames = await next();
  isOver = true;
  clearInterval(repeating);
  if (last < frames - 1) show(shown, frames - 1);
  await encoder.flush();
  say("done");
}

// Which encoder there is, with the size it makes: that of the graphics card at a fixed quality, or else the one in the
// browser, which is too slow for more than the page's own size.
async function chosen({ sizes, fps, bitrate }) {
  const [full, plain] = sizes;
  const common = { codec: "avc1.640034", latencyMode: "quality", avc: { format: "annexb" } };
  const card = { ...common, ...full, hardwareAcceleration: "prefer-hardware", bitrateMode: "quantizer" };
  const ways = [
    { ...card, framerate: fps },
    // Chrome turns down more than it is sure a card can do. At a fixed quality the rate changes nothing else.
    { ...card, framerate: 30 },
    { ...common, ...plain, bitrateMode: "variable", bitrate, framerate: fps },
  ];
  for (const way of ways) {
    if ((await VideoEncoder.isConfigSupported(way)).supported) return way;
  }
  throw new Error("There is no video encoder.");
}

let worker;

// `shares` is how much of the tab's width and height the page has.
async function record({ sizes, shares, fps, quantizer, bitrate, sound }) {
  const way = await chosen({ sizes, fps, bitrate });
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      width: { ideal: Math.round(way.width / shares[0]) },
      height: { ideal: Math.round(way.height / shares[1]) },
      frameRate: { ideal: fps },
      cursor: "never",
    },
    audio: sound && { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const read = (track, maxBufferSize) => track && new MediaStreamTrackProcessor({ track, maxBufferSize }).readable;
  const pictures = read(stream.getVideoTracks()[0], 10);
  const sounds = read(stream.getAudioTracks()[0], 200);
  worker = new Worker(URL.createObjectURL(new Blob([`(${encode})()`])));
  worker.onmessage = (event) => recorded(JSON.stringify(event.data));
  worker.onerror = (event) => recorded(JSON.stringify({ kind: "failed", said: event.message }));
  worker.postMessage({ pictures, sounds, way, shares, fps, quantizer }, [pictures, sounds].filter(Boolean));
}

function stop(frames) {
  worker.postMessage(frames);
}
