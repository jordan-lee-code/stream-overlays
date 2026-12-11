/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Now Playing, reading Spotify through the app. The overlay asks Spotify as it always has; its two requests are answered here
 * instead, the first with a stand-in and the second by the app, so that only the app ever holds the sign-in. */
(function () {
  "use strict";
  var real = window.fetch.bind(window);
  window.fetch = function (url, options) {
    var asked = String(url);
    if (asked === "https://accounts.spotify.com/api/token") {
      return Promise.resolve(new window.Response(JSON.stringify({ access_token: "app", expires_in: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }
    if (asked.indexOf("https://api.spotify.com/v1/me/player/currently-playing") === 0) return real("/spotify/now", { cache: "no-store" });
    return real(url, options);
  };
}());
