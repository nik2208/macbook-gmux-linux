#!/bin/bash
# Undo install.sh and give the panel back to the Radeon from the next boot. Run as root.
set -u
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
/usr/local/sbin/radeon display radeon 2>/dev/null || true
systemctl disable dgpu-off.service mac-wakeup-sources.service 2>/dev/null
rm -f /etc/systemd/system/dgpu-off.service /etc/systemd/system/mac-wakeup-sources.service \
      /usr/lib/systemd/system-sleep/macbook-t1-sleep /usr/local/sbin/radeon /usr/local/sbin/radeon-replug \
      /usr/local/sbin/mac-wakeup-sources /etc/sudoers.d/radeon /etc/X11/xorg.conf.d/20-igpu-only.conf \
      /etc/systemd/sleep.conf.d/hibernate.conf /etc/polkit-1/rules.d/50-allow-hibernate.rules
[ -e /usr/local/share/macbook-gmux/macbook-t1-thunderbolt.disabled ] && \
  mv /usr/local/share/macbook-gmux/macbook-t1-thunderbolt.disabled /usr/lib/systemd/system-sleep/macbook-t1-thunderbolt
rm -rf /usr/local/share/macbook-gmux
systemctl daemon-reload
echo "removed. Reboot: the panel goes back to the Radeon."
