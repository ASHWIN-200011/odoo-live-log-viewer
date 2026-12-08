/** @odoo-module ignore **/
/* Standalone viewer: deliberately independent of the Odoo backend client. */
(function () {
    "use strict";

    function start() {
        const root = document.getElementById("live-log-viewer");
        if (!root) {
            return;
        }
        const element = (name) => document.getElementById(`llv-${name}`);
        const ui = Object.fromEntries([
            "pause", "clear", "download", "level", "search", "autoscroll", "wrap",
            "message", "console", "lines", "empty", "count", "updated", "status", "status-dot",
        ].map((name) => [name, element(name)]));
        const maximumLines = 3000;
        const lines = [];
        let cursor = null;
        let partial = "";
        let currentLevel = "INFO";
        let paused = false;
        let stopped = false;
        let inFlight = false;
        let timer = null;
        let controller = null;
        let failures = 0;
        let generation = 0;
        let requestSequence = 0;
        const levelPattern = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}[,.]\d+\s+\d+\s+(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\b/;

        function status(text, state) {
            ui.status.textContent = text;
            ui["status-dot"].className = `llv-dot llv-dot-${state}`;
        }
        function message(text) {
            ui.message.textContent = text || "";
            ui.message.hidden = !text;
        }
        function levelFor(text) {
            const match = text.match(levelPattern);
            if (match) {
                currentLevel = match[1] === "WARN" ? "WARNING" : match[1];
            }
            return currentLevel;
        }
        function isViewerRequest(text) {
            // Only HTTP access records; preserve errors mentioning these URLs.
            return /\b(?:werkzeug|odoo\.http\.server):\s+.*"(?:GET|POST|HEAD|OPTIONS) \/live_log_viewer(?:[/?\s])/.test(text);
        }
        function visibleLines() {
            const level = ui.level.value;
            const query = ui.search.value.toLocaleLowerCase();
            const data = partial ? [...lines, { text: partial, level: levelFor(partial) }] : lines;
            return data.filter((line) => (
                !isViewerRequest(line.text)
                && (level === "ALL" || line.level === level || (level === "ERROR" && line.level === "CRITICAL"))
                && (!query || line.text.toLocaleLowerCase().includes(query))
            ));
        }
        function render() {
            const visible = visibleLines();
            const fragment = document.createDocumentFragment();
            for (const line of visible) {
                const row = document.createElement("div");
                row.className = `llv-line llv-level-${line.level.toLowerCase()}`;
                // Log text is never inserted as HTML.
                row.textContent = line.text || " ";
                fragment.appendChild(row);
            }
            ui.lines.replaceChildren(fragment);
            ui.empty.hidden = visible.length > 0;
            ui.empty.textContent = lines.length || partial ? "No loaded lines match your filters." : "Waiting for log entries...";
            ui.count.textContent = `${visible.length} visible · ${lines.length + (partial ? 1 : 0)} loaded`;
            if (ui.autoscroll.checked) {
                ui.console.scrollTop = ui.console.scrollHeight;
            }
        }
        function append(text) {
            const parts = (partial + text).split("\n");
            partial = parts.pop();
            for (const part of parts) {
                const value = part.replace(/\r$/, "");
                lines.push({ text: value, level: levelFor(value) });
            }
            // Bound even an exceptionally long line that never ends with a newline.
            if (partial.length > 65536) {
                lines.push({ text: `${partial.slice(0, 65536)} [long line clipped]`, level: levelFor(partial) });
                partial = partial.slice(-4096);
            }
            if (lines.length > maximumLines) {
                lines.splice(0, lines.length - maximumLines);
            }
            render();
        }
        function schedule(delay = 2000) {
            clearTimeout(timer);
            if (!stopped && !paused) {
                timer = setTimeout(poll, delay);
            }
        }
        async function poll() {
            if (stopped || paused || inFlight) {
                return;
            }
            inFlight = true;
            controller = new AbortController();
            const activeController = controller;
            const currentGeneration = generation;
            const sequence = ++requestSequence;
            const timeout = setTimeout(() => activeController.abort(), 12000);
            let nextDelay = 2000;
            try {
                const url = new URL("/live_log_viewer/read", window.location.origin);
                // Pin the request to the viewer's original database/session.
                url.searchParams.set("db", root.dataset.database);
                if (cursor) {
                    url.searchParams.set("cursor", cursor);
                }
                const response = await fetch(url, {
                    credentials: "same-origin", cache: "no-store",
                    headers: { Accept: "application/json" }, signal: activeController.signal,
                });
                if (response.status >= 500) {
                    throw new Error("Odoo is temporarily unavailable, possibly installing modules. Retrying; accumulated logs will appear when it responds.");
                }
                const isJSON = (response.headers.get("Content-Type") || "").includes("application/json");
                if (response.redirected || !isJSON || response.status === 401 || response.status === 403) {
                    stopped = true;
                    throw new Error("Your session ended or log access was revoked. Sign in again and reopen Live Logs.");
                }
                const result = await response.json();
                if (!response.ok) {
                    if ([400, 409].includes(response.status)) {
                        stopped = true;
                    }
                    throw new Error(result.error || "Unable to read the log file.");
                }
                if (typeof result.text !== "string" || typeof result.cursor !== "string") {
                    throw new Error("Unexpected response from the log server.");
                }
                if (!paused) {
                    cursor = result.cursor;
                }
                failures = 0;
                if (currentGeneration === generation && !paused) {
                    if (result.reset) {
                        lines.length = 0;
                        partial = "";
                        currentLevel = "INFO";
                    }
                    append(result.text);
                    message(result.reset ? "The log file rotated or was truncated. Showing its latest entries."
                        : result.initial_skipped ? "Showing the latest 200 lines within the last 128 KiB of the log file." : "");
                    status("Live", "live");
                    ui.updated.textContent = `Last checked: ${new Date().toLocaleTimeString()}`;
                }
                if (result.has_more) {
                    nextDelay = 500;
                }
            } catch (error) {
                if (!paused && (currentGeneration === generation || stopped)) {
                    failures += 1;
                    status(stopped ? "Stopped" : "Reconnecting", "error");
                    message(error.name === "AbortError" ? "The log request timed out. Retrying automatically." : error.message);
                    nextDelay = Math.min(30000, 2000 * (2 ** Math.min(failures, 4)));
                }
            } finally {
                clearTimeout(timeout);
                if (sequence === requestSequence) {
                    inFlight = false;
                    controller = null;
                    schedule(nextDelay);
                }
            }
        }
        ui.pause.addEventListener("click", () => {
            paused = !paused;
            ui.pause.textContent = paused ? "Resume" : "Pause";
            clearTimeout(timer);
            status(paused ? "Paused" : stopped ? "Stopped" : "Connecting", paused ? "paused" : stopped ? "error" : "connecting");
            if (!paused && !stopped) {
                schedule(0);
            }
        });
        ui.clear.addEventListener("click", () => {
            generation += 1;
            lines.length = 0;
            partial = "";
            currentLevel = "INFO";
            // Keep the cursor; an outstanding request advances it but is not displayed.
            message("");
            render();
        });
        ui.level.addEventListener("change", render);
        ui.search.addEventListener("input", render);
        ui.autoscroll.addEventListener("change", render);
        ui.wrap.addEventListener("change", () => ui.console.classList.toggle("llv-wrap", ui.wrap.checked));
        ui.download.addEventListener("click", () => {
            const content = visibleLines().map((line) => line.text).join("\n");
            const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = `odoo-${root.dataset.database.replace(/[^a-zA-Z0-9_.-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.log`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        window.addEventListener("pagehide", () => {
            clearTimeout(timer);
            controller?.abort();
        });
        window.addEventListener("pageshow", (event) => {
            if (event.persisted) {
                schedule(0);
            }
        });
        poll();
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
        start();
    }
})();
