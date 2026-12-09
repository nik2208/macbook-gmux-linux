# macbook-gmux-linux

Run a dual-GPU MacBook Pro (Intel iGPU + AMD Radeon, `apple-gmux`) on Linux the way macOS does:
**panel on the Intel GPU, Radeon powered off, and powered on only when you need it** — without rebooting.

Tested on a **MacBookPro13,3** (15" 2016, Intel HD 530 + Radeon Pro 455, T1) with Linux Mint 22.3,
kernel 7.0.0-44, Cinnamon 6.6 (Xorg). Other pre-T2 15" models with an indexed gmux (MacBookPro11,3,
11,5, 14,3) use the same mechanism but are untested.

## What you get

| | stock Linux | with this repo |
|---|---|---|
| GPU driving the panel | always the Radeon | Intel (Radeon available on demand) |
| idle power, screen on | ~21 W | ~11 W |
| suspend | `s2idle` ~14 W (battery empty in ~4 h); `deep` resumes to a white screen | `deep` (S3) ~1–2 W, clean resume |
| hibernation | image never written / restore fails | works (`HibernateMode=shutdown`) |
| Radeon for compute (Vulkan, llama.cpp) | always on | `radeon on` / `radeon off`, hot |

Suspend figures are from short (8–28 min) measurements with a worn battery; treat them as orders of magnitude.

## How it works (short version)

1. **Panel on the iGPU.** The firmware reads the NVRAM variable `gpu-power-prefs`
   (`fa4ce28d-b62f-4c99-9cc3-6815686e30f9`) at power-on and routes the panel to the GPU it names
   (`01` = integrated). Linux can write it: efivarfs marks variables immutable, so `chattr -i` first
   (a plain write fails with `EPERM`, which looks like the firmware refusing — it is not).
   Switching the mux at runtime does **not** work on this machine: after a runtime flip the other GPU
   cannot read the panel's EDID.
2. **Hot power the Radeon without vga_switcheroo resume.** `vga_switcheroo` OFF→ON makes amdgpu resume a GPU
   whose power was cut, which fails on these Macs (`SMU load firmware failed`, `amdgpu_device_ip_resume failed (-22)`,
   GPU wedged). `radeon-replug` instead removes the PCI device while the GPU is healthy, cuts power through
   the gmux (register `0x50`), and on power-up rescans the PCIe bridge, so amdgpu probes and POSTs it from scratch.
3. **Sleep fixes.** With the Radeon unbound, S3 works. The remaining problems were the Wi-Fi and the Touch Bar:
   see [`docs/FINDINGS.md`](docs/FINDINGS.md).

## Install

```bash
git clone https://github.com/nik2208/macbook-gmux-linux && cd macbook-gmux-linux
sudo ./install.sh --sudoers --applet --hibernate   # options are optional, see the top of install.sh
sudo radeon display intel                          # panel on the Intel GPU from the next boot
sudo reboot
```

After the reboot: `radeon status` should print `off`, and `radeon display` should print `now: intel`.

Recommended kernel command line (`/etc/default/grub`, then `sudo update-grub`):

```
mem_sleep_default=deep
resume=UUID=<root or swap UUID> resume_offset=<swapfile offset>   # only for hibernation with a swapfile
```

Hibernation needs swap larger than the RAM in use; with a swapfile get the offset with
`sudo filefrag -v /swapfile` (first `physical_offset`).

## Use

```bash
radeon status                 # off | on | display | powered
sudo radeon on                # Radeon as a compute device (Vulkan sees it, the panel stays on Intel)
sudo radeon off               # refused while a process holds the GPU
sudo radeon display radeon    # panel on the Radeon from the next boot (graphics, external displays)
sudo radeon display intel     # back to Intel from the next boot
```

The **Radeon Switch** Cinnamon applet (`--applet`) does the same from the panel: grey icon = off,
red = on (compute), orange = the Radeon drives the panel.

Example: run a model on the Radeon with llama.cpp's Vulkan build while the desktop stays on Intel:

```bash
sudo radeon on
llama-server -m model.gguf --device Vulkan1 -ngl 99   # Vulkan1 = the RADV device in --list-devices
```

## Caveats

- **External displays** are wired to the Radeon on these models: with the panel on Intel they do not work.
  Use `radeon display radeon` + reboot when you need them.
- With the **panel on the Radeon**, `deep` suspend and hibernation break again (amdgpu resume): use them on Intel.
- **Linux 7.1**: there is an unfixed regression where the gmux backlight is dead on MacBookPro13,3
  (bridge VGA forwarding swallows the gmux I/O ports). Stay on 7.0 / 6.x for now.
- The Touch Bar, keyboard and audio drivers for the T1 are out-of-tree; this repo assumes they are installed
  (for example with [sloik/omarchy-macbookpro13-3-t1](https://github.com/sloik/omarchy-macbookpro13-3-t1)).
- `radeon` writes to EFI NVRAM. If anything goes wrong, an NVRAM reset (Option+Cmd+P+R at power-on) returns the
  panel to the Radeon.

## Uninstall

```bash
sudo ./uninstall.sh && sudo reboot
```

## Credits

- [jaderfeijo's gist](https://gist.github.com/jaderfeijo) and the [t2linux hybrid graphics guide](https://wiki.t2linux.org/guides/hybrid-graphics/)
  for the idea of powering the dGPU off on Apple hardware.
- [sloik/omarchy-macbookpro13-3-t1](https://github.com/sloik/omarchy-macbookpro13-3-t1) (Touch Bar, Wi-Fi) and
  [davidjo/snd_hda_macbookpro](https://github.com/davidjo/snd_hda_macbookpro) (CS8409 audio).

## License

MIT
