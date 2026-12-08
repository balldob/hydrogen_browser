/* Hydrogen: the Tailscale toolbar button.
 *
 * Shows the devices on your tailnet and lets you open them, copy their
 * addresses, pick an exit node and connect or disconnect. It talks to the
 * Tailscale app already installed on the computer by running its command-line
 * tool (`tailscale status --json` and friends); Hydrogen doesn't sign in to
 * Tailscale itself or see your keys.
 *
 * Loaded from browser-init.js as chrome://browser/content/hydrogen/tailscale.sys.mjs.
 * Turn it off with the pref hydrogen.tailscale.enabled = false.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI:
    "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  PanelMultiView:
    "moz-src:///browser/components/customizableui/PanelMultiView.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
});

const WIDGET_ID = "hydrogen-tailscale-button";
const VIEW_ID = "hydrogen-tailscale-view";
const DOWNLOAD_URL = "https://tailscale.com/download";
const ADMIN_URL = "https://login.tailscale.com/admin/machines";
const TIMEOUT_MS = 15000;

const IS_WIN = AppConstants.platform == "win";
const IS_MAC = AppConstants.platform == "macosx";

function exists(path) {
  try {
    let f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(path);
    return f.exists() ? f : null;
  } catch {
    return null;
  }
}

let cliPath = undefined; // undefined = not looked yet, null = not installed

async function findCli() {
  if (cliPath) {
    return cliPath;
  }
  let candidates = [];
  if (IS_WIN) {
    for (let v of ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"]) {
      let dir = Services.env.get(v);
      if (dir) {
        candidates.push(`${dir}\\Tailscale\\tailscale.exe`);
      }
    }
  } else if (IS_MAC) {
    candidates.push(
      "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
      "/opt/homebrew/bin/tailscale",
      "/usr/local/bin/tailscale"
    );
  } else {
    candidates.push(
      "/usr/bin/tailscale",
      "/usr/local/bin/tailscale",
      "/usr/sbin/tailscale"
    );
  }
  for (let c of candidates) {
    if (exists(c)) {
      return (cliPath = c);
    }
  }
  try {
    return (cliPath = await lazy.Subprocess.pathSearch(
      IS_WIN ? "tailscale.exe" : "tailscale"
    ));
  } catch {
    return (cliPath = null);
  }
}

/** Runs the Tailscale CLI; resolves to { code, output }. */
async function run(args) {
  let command = await findCli();
  if (!command) {
    throw new Error("not-installed");
  }
  let proc = await lazy.Subprocess.call({
    command,
    arguments: args,
    stderr: "stdout",
  });
  let timer = setTimeout(() => proc.kill(), TIMEOUT_MS);
  let output = "";
  try {
    for (let chunk; (chunk = await proc.stdout.readString()); ) {
      output += chunk;
    }
    let { exitCode } = await proc.wait();
    return { code: exitCode, output: output.trim() };
  } finally {
    clearTimeout(timer);
  }
}

function shortName(node) {
  let dns = (node.DNSName || "").replace(/\.$/, "");
  return dns.split(".")[0] || node.HostName || "?";
}

function address(node) {
  // The MagicDNS name works in the browser when MagicDNS is on; otherwise
  // fall back to the Tailscale IPv4 address.
  let dns = (node.DNSName || "").replace(/\.$/, "");
  return dns || node.TailscaleIPs?.find(ip => !ip.includes(":")) || "";
}

function ipv4(node) {
  return node.TailscaleIPs?.find(ip => !ip.includes(":")) || "";
}

export const HydrogenTailscale = {
  _initialized: false,
  _status: null,

  init() {
    if (
      this._initialized ||
      !Services.prefs.getBoolPref("hydrogen.tailscale.enabled", true)
    ) {
      return;
    }
    this._initialized = true;

    lazy.CustomizableUI.createWidget({
      id: WIDGET_ID,
      type: "view",
      viewId: VIEW_ID,
      localized: false,
      label: "Tailscale",
      tooltiptext: "Tailscale: your devices",
      defaultArea: lazy.CustomizableUI.AREA_NAVBAR,
      onBeforeCreated: doc => {
        if (!doc.getElementById(VIEW_ID)) {
          let view = doc.createXULElement("panelview");
          view.id = VIEW_ID;
          view.setAttribute("flex", "1");
          let body = doc.createXULElement("vbox");
          body.className = "panel-subview-body hydrogen-ts-body";
          view.appendChild(body);
          doc.getElementById("appMenu-viewCache").appendChild(view);
        }
      },
      onViewShowing: event => {
        let view = event.target;
        this._render(view, this._status, true);
        this.refresh().then(() => this._render(view, this._status, false));
      },
    });

    // Light the button up if Tailscale is connected, without slowing startup.
    setTimeout(() => this.refresh().catch(() => {}), 5000);
  },

  async refresh() {
    let status;
    try {
      let { code, output } = await run(["status", "--json"]);
      if (code == 0 || output.startsWith("{")) {
        try {
          status = { kind: "ok", data: JSON.parse(output) };
        } catch {
          status = { kind: "error", message: output };
        }
      } else {
        status = { kind: "error", message: output || `exit code ${code}` };
      }
    } catch (e) {
      status =
        e.message == "not-installed"
          ? { kind: "not-installed" }
          : { kind: "error", message: e.message };
    }
    this._status = status;
    this._updateButtons();
    return status;
  },

  _state(status = this._status) {
    if (!status) {
      return "unknown";
    }
    if (status.kind != "ok") {
      return status.kind;
    }
    return status.data.BackendState == "Running" ? "connected" : "off";
  },

  _updateButtons() {
    let state = this._state();
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      let button = win.document.getElementById(WIDGET_ID);
      if (button) {
        button.setAttribute("tsstate", state);
        let exitNode = this._exitNode();
        button.setAttribute(
          "tooltiptext",
          state == "connected"
            ? `Tailscale: connected${exitNode ? `, browsing through ${shortName(exitNode)}` : ""}`
            : state == "off"
              ? "Tailscale: disconnected"
              : state == "not-installed"
                ? "Tailscale isn't installed"
                : "Tailscale"
        );
        button.toggleAttribute("tsexitnode", !!exitNode);
      }
    }
  },

  _peers() {
    let peers = Object.values(this._status?.data?.Peer || {});
    return peers.sort(
      (a, b) =>
        Number(!!b.Online) - Number(!!a.Online) ||
        shortName(a).localeCompare(shortName(b))
    );
  },

  _exitNode() {
    return this._peers().find(p => p.ExitNode) || null;
  },

  async _do(view, args, busyText) {
    this._render(view, this._status, true, busyText);
    let message = null;
    try {
      let { code, output } = await run(args);
      if (code != 0) {
        message = output || `tailscale ${args.join(" ")} failed (${code})`;
      }
    } catch (e) {
      message = e.message;
    }
    await this.refresh();
    this._render(view, this._status, false, null, message);
  },

  _openApp() {
    let dir = cliPath && cliPath.replace(/[\\/][^\\/]+$/, "");
    let app = IS_WIN
      ? exists(`${dir}\\tailscale-ipn.exe`)
      : IS_MAC
        ? exists("/Applications/Tailscale.app")
        : null;
    if (app) {
      app.launch();
      return true;
    }
    return false;
  },

  _render(view, status, busy, busyText = null, error = null) {
    let doc = view.ownerDocument;
    let win = doc.defaultView;
    let body = view.querySelector(".hydrogen-ts-body");
    body.replaceChildren();

    let el = (tag, props = {}, ...kids) => {
      let e = tag.includes(":")
        ? doc.createElementNS("http://www.w3.org/1999/xhtml", tag.split(":")[1])
        : doc.createXULElement(tag);
      for (let [k, v] of Object.entries(props)) {
        if (k == "onclick") {
          e.addEventListener("command", v);
        } else if (k == "class") {
          e.className = v;
        } else if (k == "text") {
          e.textContent = v;
        } else if (v !== null && v !== false) {
          e.setAttribute(k, v === true ? "true" : v);
        }
      }
      e.append(...kids);
      return e;
    };
    let button = (label, onclick, extra = {}) =>
      el("toolbarbutton", {
        class: "subviewbutton" + (extra.class ? " " + extra.class : ""),
        label,
        onclick,
        ...Object.fromEntries(
          Object.entries(extra).filter(([k]) => k != "class")
        ),
      });
    let open = url => {
      win.openTrustedLinkIn(url, "tab");
      lazy.PanelMultiView.hidePopup(view.closest("panel"));
    };
    // Most things running on your own devices (routers, NAS pages, home
    // servers) only speak plain http, which Hydrogen's HTTPS-only mode would
    // block. Allow it for devices opened from this panel, until you quit.
    let openDevice = url => {
      let principal = Services.scriptSecurityManager.createContentPrincipal(
        Services.io.newURI(url),
        {}
      );
      Services.perms.addFromPrincipal(
        principal,
        "https-only-load-insecure",
        Ci.nsIPermissionManager.ALLOW_ACTION,
        Ci.nsIPermissionManager.EXPIRE_SESSION
      );
      open(url);
    };
    let separator = () => el("toolbarseparator");
    let heading = text => el("html:h2", { class: "hydrogen-ts-heading", text });
    let note = (text, cls = "") =>
      el("html:p", { class: "hydrogen-ts-note " + cls, text });

    let state = this._state(status);
    let data = status?.data;
    let header = el(
      "html:div",
      { class: "hydrogen-ts-header" },
      el("html:span", { class: "hydrogen-ts-dot", tsstate: state }),
      el(
        "html:div",
        {},
        el("html:div", { class: "hydrogen-ts-title", text: "Tailscale" }),
        el("html:div", {
          class: "hydrogen-ts-sub",
          text:
            busy && busyText
              ? busyText
              : state == "connected"
                ? `Connected as ${shortName(data.Self)}${data.CurrentTailnet?.Name ? ` on ${data.CurrentTailnet.Name}` : ""}`
                : state == "off"
                  ? data.BackendState == "NeedsLogin"
                    ? "Not signed in"
                    : "Disconnected"
                  : state == "not-installed"
                    ? "Not installed on this computer"
                    : busy
                      ? "Checking..."
                      : "Can't reach Tailscale",
        })
      )
    );
    body.append(header);

    if (error) {
      body.append(note(error, "hydrogen-ts-error"));
    }

    if (state == "not-installed") {
      body.append(
        note(
          "Install the Tailscale app and sign in, and your devices will show up here."
        ),
        button("Get Tailscale", () => open(DOWNLOAD_URL), {
          class: "hydrogen-ts-primary",
        })
      );
      return;
    }
    if (state == "unknown") {
      return;
    }
    if (state == "error") {
      body.append(
        note(status.message, "hydrogen-ts-error"),
        note("Make sure the Tailscale app is running, then try again."),
        button("Open the Tailscale app", () => this._openApp(), {
          hidden: IS_WIN || IS_MAC ? null : true,
        }),
        button("Try again", () => this._do(view, ["version"], "Checking..."))
      );
      return;
    }
    if (state == "off") {
      if (data.BackendState == "NeedsLogin") {
        body.append(
          note("Sign in from the Tailscale app to see your devices."),
          button("Open the Tailscale app", () => this._openApp(), {
            class: "hydrogen-ts-primary",
            hidden: IS_WIN || IS_MAC ? null : true,
          })
        );
        return;
      }
      body.append(
        button("Connect", () => this._do(view, ["up"], "Connecting..."), {
          class: "hydrogen-ts-primary",
          disabled: busy,
        }),
        // `tailscale up` refuses if settings were changed in the app; the app
        // itself can always connect.
        button("Open the Tailscale app", () => this._openApp(), {
          hidden: IS_WIN || IS_MAC ? null : true,
        })
      );
      return;
    }

    // Connected: list the devices.
    let peers = this._peers();
    body.append(separator(), heading("Devices"));
    if (!peers.length) {
      body.append(note("No other devices on your tailnet yet."));
    }
    let list = el("vbox", { class: "hydrogen-ts-list" });
    for (let p of peers) {
      let ip = ipv4(p);
      let row = el(
        "hbox",
        { class: "hydrogen-ts-row", align: "center" },
        button(shortName(p), () => openDevice(`http://${address(p)}/`), {
          class: "hydrogen-ts-device",
          flex: "1",
          tsonline: !!p.Online,
          tooltiptext: `Open http://${address(p)}/\n${p.OS || ""}${p.Online ? "" : " (offline)"}`,
        }),
        el("html:span", { class: "hydrogen-ts-ip", text: ip }),
        button("", () => {
          Cc["@mozilla.org/widget/clipboardhelper;1"]
            .getService(Ci.nsIClipboardHelper)
            .copyString(ip);
        }, {
          class: "hydrogen-ts-copy",
          tooltiptext: `Copy ${ip}`,
          hidden: ip ? null : true,
        })
      );
      list.append(row);
    }
    body.append(list);

    // Exit nodes: send all of this computer's traffic through one of your devices.
    let exitNodes = peers.filter(p => p.ExitNodeOption);
    if (exitNodes.length) {
      let current = this._exitNode();
      body.append(
        separator(),
        heading("Exit node"),
        note("Browse the internet through one of your own devices.")
      );
      let choice = (label, value, checked, enabled = true) =>
        button(
          label,
          () =>
            checked ||
            this._do(view, ["set", `--exit-node=${value}`], "Switching..."),
          {
            class: "hydrogen-ts-exit",
            type: "checkbox",
            checked,
            disabled: busy || !enabled,
          }
        );
      body.append(choice("None (direct)", "", !current));
      for (let p of exitNodes) {
        body.append(
          choice(
            shortName(p) + (p.Online ? "" : " (offline)"),
            ipv4(p),
            !!p.ExitNode,
            p.Online
          )
        );
      }
    }

    body.append(
      separator(),
      button("Tailscale admin console", () => open(ADMIN_URL)),
      button("Disconnect", () => this._do(view, ["down"], "Disconnecting..."), {
        disabled: busy,
      })
    );
  },
};
