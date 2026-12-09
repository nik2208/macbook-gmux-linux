# Findings — MacBookPro13,3 (2016 15", HD 530 + Radeon Pro 455, T1) on Linux 7.0

Each entry: what you see in the logs, the cause, the fix. Measured on Linux Mint 22.3, kernel 7.0.0-44,
gmux 4.0.29 (indexed), firmware 529.120.1.0.0.

## 1. The panel is always on the Radeon

- **Log:** `i915 0000:00:02.0: [drm] [ENCODER:..:DDI A/PHY A] failed to retrieve link info, disabling eDP`
- **Cause:** the firmware routes the panel (display and DDC/AUX) to the dGPU when `gpu-power-prefs` is `00`.
  i915 probes with the mux on the other side, cannot read the panel and disables eDP, so
  `echo IGD > /sys/kernel/debug/vgaswitcheroo/switch` is refused (`client 1 refused switch`).
- **What does not work:**
  - flipping the gmux registers at runtime (`SWITCH_DISPLAY`/`SWITCH_DDC` through the `apple_gmux` debugfs) and
    re-probing i915 (PCI remove/rescan): the eDP connector appears as `connected` but the EDID is 0 bytes;
  - forcing the mux to IGD from a patched `apple-gmux` in the initramfs: same result, panel not ready.
- **Fix:** write `01` to the NVRAM variable and reboot. The variable is
  `gpu-power-prefs-fa4ce28d-b62f-4c99-9cc3-6815686e30f9`, content `07 00 00 80 | 01 00 00 00`
  (attributes, then data). efivarfs files are immutable by default: `chattr -i` first, otherwise the write fails
  with `Operation not permitted`, which is easy to misread as the T1 firmware refusing writes from Linux.
- **Also needed:** an Xorg config that never adds the dGPU (`AutoAddGPU false`, `modesetting` on `PCI:0:2:0`).
  Without it Xorg can pick the Radeon as the output provider and scan out to a mux input that is not connected.

## 2. The Radeon cannot be powered off and on again with vga_switcheroo

- **Log after `OFF` then `ON`:**
  `amdgpu: SMU load firmware failed`, `amdgpu_device_ip_resume failed (-22)`,
  then `ring sdma0 timeout`, `GPU reset begin!`, `GPU Recovery Failed: -22`. Processes using the GPU end in D state;
  only a reboot recovers it. The same SMU failure appears on resume from `deep` (S3) when the Radeon is bound.
- **Cause:** amdgpu resumes a GPU whose power was cut by the gmux and does not re-POST it.
- **Fix (`radeon-replug`):** never let amdgpu resume a powered-off GPU.
  - off: remove the PCI functions `01:00.1` and `01:00.0` (amdgpu unbinds while the GPU is healthy), then
    gmux register `0x50` ← `1`, `0` (power off);
  - on: `0x50` ← `1`, `0`, wait, `1`, `3` (power on), wait 3 s, rescan bridge `00:01.0`.
    amdgpu probes from scratch: `Fetched VBIOS from VFCT` … `GPU posting now...`. Three on/off cycles in a row with
    Vulkan rendering in between, no errors.

- **Powering off right after powering on deadlocks (fixed):** if the HDMI audio function `01:00.1` is removed while
  `snd_hda_intel` is still probing it, `azx_remove` waits forever (`INFO: task radeon-replug blocked for more than
  122 seconds`, `azx_remove` / `pci_stop_and_remove_bus_device_locked` in the trace); only a reboot recovers.
  The same race left a stale `polaris11` node in the KFD topology (`/sys/class/kfd/kfd/topology/nodes`), after which
  `open("/dev/kfd")` fails with `EINVAL` for every ROCm program until reboot (Vulkan is unaffected).
  `radeon-replug` now rescans with `drivers_autoprobe` off, binds only `01:00.0`, leaves the audio function without
  a driver (`driver_override=none`: the external ports are dead with the panel on the iGPU anyway), waits for
  `udevadm settle` before any removal and serializes runs with a lock.

## 3. `deep` suspend woke up after ~1 minute

- **Log:** `PM: suspend entry (deep)`, `PM: suspend exit` ~73 s later without user input.
- **Cause:** `ARPT` (Wi-Fi, BCM43602) was enabled as a wakeup source again. brcmfmac re-initialises on every resume
  (`phy0` → `phy1` → `phy2`) and re-enables its own wakeup, so disabling it only at boot is not enough.
- **Fix:** disable the Wi-Fi/USB wakeup sources in the `pre` step of every sleep (`system-sleep/macbook-t1-sleep`).

## 4. Hibernation: the image was never restored

- **Log on the next boot:** `PM: Image not found (code -22)`; the swap header was clean.
- **Diagnosis with `/sys/power/disk = test_resume`:** the image is written (2.3 GB in 2 s) and read back
  (`Image signature found, resuming`, `Image successfully loaded`), then:
  `brcmfmac 0000:03:00.0: brcmf_pcie_pm_enter_D3: Timeout on response for entering D3 substate`,
  `pci_pm_freeze returns -5`, `PM: quiesce of devices aborted`, `PM: hibernation: Failed to load image, recovering.`
  and the Wi-Fi is dead afterwards.
- **Fix:** unload `brcmfmac` before hibernation and load it again after; `HibernateMode=shutdown`.
  brcmfmac is not in the initramfs, so the restore kernel never probes it.
- **Ubuntu/Mint detail:** `CanHibernate` answers `no` because `com.ubuntu.desktop.rules` returns
  `polkit.Result.NO` for every hibernate action, not because of the hardware. A rule in `/etc/polkit-1/rules.d`
  that sorts earlier re-enables it.

## 5. After hibernation: Touch Bar, keyboard, mouse and audio die

- **Log right after resume:** `apple-touchbar ...: tb: Duplicate connect to tbkbd input device`,
  `input: failed to attach handler appletb to device input4, error: -17`, then
  `list_add double add: new=..., prev=..., next=...` (`WARNING: lib/list_debug.c:35`, workqueue `usb_hub_wq hub_event`),
  later `BUG: unable to handle page fault` in `input_pass_values`, and audio codec probe fails
  (`snd_hda_codec_cs8409 hdaudioC0D0: probe with driver snd_hda_codec_cs8409 failed with error -22`).
- **Cause:** after the restore the T1 (iBridge, `05ac:8600`) re-enumerates on USB and the out-of-tree
  `apple_touchbar` driver registers its input handler a second time, corrupting the kernel's input handler list.
  Everything that registers input devices afterwards (keyboard, trackpad, jack detection) breaks. Reloading the
  modules does not repair the list: reboot.
- **Fix (in place, verification pending):** unload `apple_touchbar` and `apple_ibridge` before hibernation, load them again after.

## 6. After hibernation the firmware powers the Radeon again

- `radeon status` → `powered` (gmux power register `03`, no driver bound): the GPU draws power for nothing.
- **Fix:** in the `post` step, if `01:00.0` is not on the bus, run `radeon-replug off`.

## 7. Power figures

| state | measured |
|---|---|
| idle, panel on, Radeon bound (stock) | ~21 W |
| idle, panel on, Radeon off | ~11 W |
| `s2idle`, Radeon bound (stock) | ~13–14 W |
| `s2idle`, Radeon off | ~4–5 W |
| `deep`, Radeon off | ~1–2 W |

Battery 48 Wh of 76 Wh design (2670 cycles). Fuel-gauge resolution makes the short suspend figures approximate.

## 8. llama.cpp on the Radeon Pro 455 (2 GB, Polaris 11)

llama.cpp b13101 Vulkan build, `Qwen3-1.7B-Q4_K_M`, fully offloaded (`--device Vulkan1 -ngl 99`):
prompt 252 tok/s, generation 40 tok/s, with the panel on Intel and the Radeon powered on only for the run.
