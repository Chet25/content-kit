(() => {
  /* CORE */
  /* FIELD */
  const page = /* DESK */ "";
  function mount(container, options = {}) {
    if (!window.crypto?.randomUUID)
      throw Error("Serve the editor over HTTPS or localhost.");
    if (typeof container === "string")
      container = document.querySelector(container);
    if (options.format === "html") {
      if (!(container instanceof HTMLTextAreaElement))
        throw Error("HTML mode needs a textarea.");
      return mountField(container, options);
    }
    if (container instanceof HTMLTextAreaElement)
      throw Error('Specify format "html" for a textarea.');
    if (!(container instanceof HTMLElement) || container.childElementCount)
      throw Error("Provide an empty editor container.");
    const frame = document.createElement("iframe");
    frame.title = options.label || "Article editor";
    frame.style.cssText =
      "width:100%;height:100%;min-height:240px;display:block;border:0";
    let desk,
      disposed = false,
      cancel;
    function current() {
      if (!desk || disposed)
        throw Error("Await editor.ready before using a mounted editor.");
      return desk;
    }
    const api = {
      isBusy: () => current().isBusy(),
      getValue: () => current().snapshotValue(),
      setValue: (value) => current().replaceValue(value),
      destroy() {
        disposed = true;
        cancel();
        frame.remove();
        desk = null;
      },
    };
    api.ready = new Promise((resolve, reject) => {
      cancel = () => reject(new Error("Editor removed before startup."));
      frame.onload = () => {
        if (disposed) return;
        try {
          desk = frame.contentWindow.ContentDesk;
          if (!desk)
            throw Error(
              "Editor unavailable. Check the site's frame and script policy.",
            );
          desk.attach(options);
          resolve(api);
        } catch (e) {
          desk = null;
          reject(e);
        }
      };
      frame.srcdoc = page;
      container.append(frame);
    });
    return api;
  }
  window.ContentKit = Object.freeze({ mount, ...ContentCore });
})();
