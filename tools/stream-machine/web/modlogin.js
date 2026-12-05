/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Swaps the secret on the end of a moderator's full access link for a sign-in kept by this browser, and goes to the dashboard.
 * The secret is the part after the #, which a browser never sends in an address, so it does not end up in anybody's logs. */
(function () {
  "use strict";
  var said = document.getElementById("said");
  fetch("/api/mod/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: window.location.hash.slice(1) }) })
    .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "That did not work."); window.location.replace("/app"); }); })
    .catch(function (e) { said.textContent = e.message; said.className = "bad"; });
}());
