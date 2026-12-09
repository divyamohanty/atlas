// Wraps the Mixcloud embed. Audio always plays through Mixcloud's own player,
// which is what keeps playback licensed; we only add next/previous around it.

const WIDGET_API = 'https://widget.mixcloud.com/media/js/widgetApi.js';

let apiPromise;
function loadApi() {
  apiPromise ??= new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = WIDGET_API;
    s.onload = () => resolve(window.Mixcloud ?? null);
    s.onerror = () => resolve(null); // the player still works without auto-advance
    document.head.append(s);
  });
  return apiPromise;
}

export function createPlayer(slot, { onEnded, onError, onPlayState }) {
  let token = 0;

  return {
    /** Forgets the current set so its late events are ignored (used when live radio takes over). */
    clear() {
      token++;
    },
    /** Loads a set by its Mixcloud key (for example "/user/mix-name/"). */
    async load(key, title, autoplay = true) {
      const mine = ++token;
      const iframe = document.createElement('iframe');
      iframe.title = `Mixcloud player: ${title}`;
      iframe.allow = 'autoplay; encrypted-media';
      iframe.loading = 'eager';
      iframe.src =
        'https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&hide_artwork=1' +
        `&autoplay=${autoplay ? 1 : 0}&feed=${encodeURIComponent(key)}`;
      slot.replaceChildren(iframe);

      const api = await loadApi();
      if (!api || mine !== token) return;
      try {
        const widget = api.PlayerWidget(iframe);
        await widget.ready;
        if (mine !== token) return;
        widget.events.ended.on(() => mine === token && onEnded());
        widget.events.error.on((e) => mine === token && onError(e));
        widget.events.play.on(() => mine === token && onPlayState(true));
        widget.events.pause.on(() => mine === token && onPlayState(false));
      } catch (err) {
        console.warn('Mixcloud widget events unavailable', err);
      }
    },
  };
}
