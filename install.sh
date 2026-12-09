#!/bin/bash
# Install macbook-gmux-linux. Run as root:  sudo ./install.sh [--hibernate] [--sudoers] [--applet]
#   --hibernate  HibernateMode=shutdown + polkit rule re-enabling hibernation (Ubuntu/Mint disable it)
#   --sudoers    passwordless 'radeon' for the invoking user (needed by the applet)
#   --applet     install the Cinnamon applet for the invoking user
# The panel GPU is NOT switched here: run 'sudo radeon display intel' and reboot when ready.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
cd "$(dirname "$0")"
USER_NAME=${SUDO_USER:-}

install -m755 bin/radeon bin/radeon-replug sbin/mac-wakeup-sources /usr/local/sbin/
install -Dm644 xorg/20-igpu-only.conf /usr/local/share/macbook-gmux/20-igpu-only.conf
install -m644 systemd/dgpu-off.service systemd/mac-wakeup-sources.service /etc/systemd/system/
install -m755 system-sleep/macbook-t1-sleep /usr/lib/systemd/system-sleep/macbook-t1-sleep
# an older hook doing a subset of the same work would unload modules twice
if [ -e /usr/lib/systemd/system-sleep/macbook-t1-thunderbolt ]; then
  mv /usr/lib/systemd/system-sleep/macbook-t1-thunderbolt /usr/local/share/macbook-gmux/macbook-t1-thunderbolt.disabled
fi
systemctl daemon-reload
systemctl enable dgpu-off.service mac-wakeup-sources.service

for arg in "$@"; do case "$arg" in
  --hibernate)
    install -Dm644 config/sleep-hibernate.conf /etc/systemd/sleep.conf.d/hibernate.conf
    install -Dm644 config/50-allow-hibernate.rules /etc/polkit-1/rules.d/50-allow-hibernate.rules ;;
  --sudoers)
    [ -n "$USER_NAME" ] || { echo "--sudoers: run through sudo" >&2; exit 1; }
    echo "$USER_NAME ALL=(root) NOPASSWD: /usr/local/sbin/radeon" > /tmp/radeon.sudoers
    visudo -cf /tmp/radeon.sudoers && install -m440 /tmp/radeon.sudoers /etc/sudoers.d/radeon; rm -f /tmp/radeon.sudoers ;;
  --applet)
    [ -n "$USER_NAME" ] || { echo "--applet: run through sudo" >&2; exit 1; }
    D=$(getent passwd "$USER_NAME" | cut -d: -f6)/.local/share/cinnamon/applets
    sudo -u "$USER_NAME" mkdir -p "$D"
    sudo -u "$USER_NAME" cp -r applet/radeon-switch@nik2208 "$D/"
    echo "applet installed: add it from Applets settings (Radeon Switch)" ;;
  *) echo "unknown option $arg" >&2; exit 1 ;;
esac; done

echo "installed. Panel GPU: $(/usr/local/sbin/radeon display | tr '\n' ' ')"
echo "to move the panel to the Intel GPU: sudo radeon display intel && reboot"
