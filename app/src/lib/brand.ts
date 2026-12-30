/** The app's name, as its windows, titles, and wordmark show it; the tool and its server keep their own. */
export const APP_NAME = "Video Production";

/** The tool's version, which the server fills in when it serves the page. */
export const VERSION = (() => {
  const content = document
    .querySelector<HTMLMetaElement>('meta[name="video-production-version"]')
    ?.content.trim();
  return content && !content.startsWith("{{") ? content : null;
})();
