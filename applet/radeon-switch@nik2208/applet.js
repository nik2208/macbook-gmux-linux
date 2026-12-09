// Radeon Switch — Cinnamon applet for dual-GPU MacBook Pros (apple-gmux).
// Drives /usr/local/sbin/radeon through passwordless sudo (see the README):
//   radeon status|on|off            hot power the dGPU as a compute device, panel stays on the iGPU
//   radeon display [intel|radeon]   GPU that drives the panel from the next boot (reboot needed)
const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Util = imports.misc.util;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;

const CMD = "sudo -n /usr/local/sbin/radeon";
const REFRESH_S = 15;
const LABEL = { off: "off", on: "on (compute)", display: "driving the panel", powered: "powered, no driver", "?": "unknown" };

class RadeonSwitch extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.dir = metadata.path;
        this.busy = false;
        this.state = { power: "?", now: "?", next: "?" };

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        this.statusItem = new PopupMenu.PopupMenuItem("…", { reactive: false });
        this.menu.addMenuItem(this.statusItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this.powerItem = new PopupMenu.PopupMenuItem("Power on Radeon (compute)");
        this.powerItem.connect("activate", () => this._togglePower());
        this.menu.addMenuItem(this.powerItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addMenuItem(new PopupMenu.PopupMenuItem("Panel GPU from next boot:", { reactive: false }));
        this.intelItem = new PopupMenu.PopupMenuItem("Intel (battery, Radeon on demand)");
        this.intelItem.connect("activate", () => this._setDisplay("intel"));
        this.menu.addMenuItem(this.intelItem);
        this.radeonItem = new PopupMenu.PopupMenuItem("Radeon (graphics, external displays)");
        this.radeonItem.connect("activate", () => this._setDisplay("radeon"));
        this.menu.addMenuItem(this.radeonItem);

        this.rebootItem = new PopupMenu.PopupMenuItem("Reboot now to apply");
        this.rebootItem.connect("activate", () => Util.spawnCommandLine("cinnamon-session-quit --reboot"));
        this.menu.addMenuItem(this.rebootItem);

        this._refresh();
        this._timer = Mainloop.timeout_add_seconds(REFRESH_S, () => { this._refresh(); return true; });
    }

    on_applet_clicked() {
        this._refresh();
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        if (this._timer) Mainloop.source_remove(this._timer);
    }

    _run(args, cb) {
        Util.spawnCommandLineAsyncIO(`${CMD} ${args}`, (out, err, code) => cb((out || "").trim(), (err || "").trim(), code));
    }

    _refresh() {
        if (this.busy) return;
        this._run("status", (out) => {
            this.state.power = out in LABEL ? out : "?";
            this._run("display", (d) => {
                const now = /^now: (\w+)/m.exec(d), next = /^next boot: (\w+)/m.exec(d);
                this.state.now = now ? now[1] : "?";
                this.state.next = next ? next[1] : "?";
                this._update();
            });
        });
    }

    _update() {
        const s = this.state;
        const icon = s.power === "display" ? "radeon-display" : s.power === "on" ? "radeon-on" : "radeon-off";
        this.set_applet_icon_path(`${this.dir}/icons/${icon}.svg`);
        this.set_applet_tooltip(`Radeon: ${LABEL[s.power]}\nPanel: ${s.now}`);
        this.statusItem.label.set_text(`Radeon: ${LABEL[s.power]}  ·  panel: ${s.now}`);

        this.powerItem.label.set_text(s.power === "on" ? "Power off Radeon" : "Power on Radeon (compute)");
        this.powerItem.setSensitive(s.power !== "display" && !this.busy);

        this.intelItem.setOrnament(s.next === "intel" ? PopupMenu.OrnamentType.DOT : PopupMenu.OrnamentType.NONE);
        this.radeonItem.setOrnament(s.next === "radeon" ? PopupMenu.OrnamentType.DOT : PopupMenu.OrnamentType.NONE);
        this.rebootItem.actor.visible = s.next !== "?" && s.now !== s.next;
    }

    _togglePower() {
        const action = this.state.power === "on" ? "off" : "on";
        this.busy = true;
        this.statusItem.label.set_text(action === "on" ? "Powering on the Radeon…" : "Powering off the Radeon…");
        this._run(action, (out, err) => {
            this.busy = false;
            Main.notify("Radeon", err || `Radeon: ${LABEL[out] || out}`);
            this._refresh();
        });
    }

    _setDisplay(gpu) {
        this._run(`display ${gpu}`, (out, err) => {
            Main.notify("Panel GPU", err || out.split("\n")[0]);
            this._refresh();
        });
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new RadeonSwitch(metadata, orientation, panelHeight, instanceId);
}
