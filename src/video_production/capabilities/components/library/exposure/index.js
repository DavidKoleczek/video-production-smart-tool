/** The drawings with how many frames each is up. One can be given as its file alone. */
function sheetOf({ drawings, hold }) {
  if (!Array.isArray(drawings)) {
    throw new Error('The drawings are a list of {"asset", "hold"}, in the order they are shown.');
  }
  return drawings.map((each, index) => {
    const { asset, hold: own } = typeof each === "string" ? { asset: each } : (each ?? {});
    if (typeof asset !== "string") {
      throw new Error(`Drawing ${index + 1} names no picture. Give it an "asset", such as "assets/walk-1.png".`);
    }
    return { asset, hold: Math.max(1, Math.round(own ?? hold)) };
  });
}

/** Which drawing is up at a frame. */
function drawingAt(sheet, frame, ends) {
  const length = sheet.reduce((sum, { hold }) => sum + hold, 0);
  let at = Math.max(0, frame);
  if (ends === "hold") {
    at = Math.min(at, length - 1);
  } else if (ends === "swing" && sheet.length > 1) {
    // Back over those between the two ends, which are each up once and not twice.
    const last = sheet.at(-1).hold;
    const around = 2 * length - sheet[0].hold - last;
    at %= around;
    at = at < length ? at : length - last - 1 - (at - length);
  } else {
    at %= length;
  }
  for (const [index, { hold }] of sheet.entries()) {
    if (at < hold) {
      return index;
    }
    at -= hold;
  }
  return sheet.length - 1;
}

/** The element of a drawing, read the first time it is needed and kept from then on. */
function read({ images, root, asset }, path) {
  let entry = images.get(path);
  if (!entry) {
    const image = document.createElement("img");
    image.style.cssText =
      "position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; visibility: hidden";
    image.src = asset(path);
    root.append(image);
    const ready = image.decode().then(
      () => {
        entry.isReady = true;
      },
      () => {
        images.delete(path);
        image.remove();
        throw new Error(`${path} is missing, or is not a picture. Put the file back, or take it off the sheet.`);
      },
    );
    entry = { image, ready, isReady: false };
    images.set(path, entry);
  }
  return entry;
}

function show(state, path) {
  for (const [each, { image }] of state.images) {
    image.style.visibility = each === path ? "inherit" : "hidden";
  }
}

export default {
  async setup({ root, asset, params }) {
    const state = { root, asset, images: new Map(), empty: document.createElement("div") };
    state.empty.style.cssText =
      "position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0.6; font-weight: 500";
    state.empty.textContent = "No drawings yet";
    root.append(state.empty);
    await Promise.all(sheetOf(params).map(({ asset: path }) => read(state, path).ready));
    return state;
  },

  render({ t, fps, params, height }, state) {
    const sheet = sheetOf(params);
    state.empty.style.visibility = sheet.length === 0 ? "inherit" : "hidden";
    state.empty.style.fontSize = `${height / 22}px`;
    if (sheet.length === 0) {
      show(state, null);
      return undefined;
    }
    // Every drawing is asked for, so one that was just put on the sheet is there when its turn comes.
    const entries = sheet.map(({ asset }) => read(state, asset));
    const now = drawingAt(sheet, Math.floor(t * fps + 0.5), params.ends);
    const path = sheet[now].asset;
    if (entries[now].isReady) {
      entries.forEach(({ ready }) => ready.catch(() => {}));
      show(state, path);
      return undefined;
    }
    return entries[now].ready.then(() => show(state, path));
  },
};
