# Installing Eloterm

Eloterm's packages are on the [releases page](https://github.com/agneliox/eloterm/releases/latest). The commands below
install version 0.1.17; for a later version, change the version in the file names. Each file on the releases page shows
its SHA-256 checksum next to it, so you can check a download before you open it (shown for each system below).

The packages are not signed yet, so macOS and Windows warn the first time you open Eloterm; how to get past each
warning is below.

## Linux

There are two packages. Use the **.deb** on Debian and Ubuntu; use the **AppImage** on any other distribution.

### Debian and Ubuntu (.deb)

Download the package. This only saves the file in the current folder; nothing is installed yet:

```bash
curl -LO https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-0.1.17-amd64.deb
```

Check it (compare with the checksum on the releases page):

```bash
sha256sum eloterm-0.1.17-amd64.deb
```

Install it, from the folder where you downloaded it. Keep the `./`: without it, `apt` looks for a package of that name
online instead of using your file. `apt` also installs what Eloterm needs, including `libsecret-tools` for the keychain:

```bash
sudo apt install ./eloterm-0.1.17-amd64.deb
```

Open **Eloterm** from the applications menu, or start it from a terminal (`eloterm: command not found` means the
install step above was skipped or failed):

```bash
eloterm
```

You can delete the downloaded .deb file now. To update, download the new .deb and run the same `apt install` again: Eloterm tells you when a new version is out, but
the package manager installs it. To remove Eloterm:

```bash
sudo apt remove eloterm
```

### Any distribution (AppImage)

Download it:

```bash
curl -LO https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-0.1.17-x86_64.AppImage
```

Check it (compare with the checksum on the releases page):

```bash
sha256sum eloterm-0.1.17-x86_64.AppImage
```

Make it runnable:

```bash
chmod +x eloterm-0.1.17-x86_64.AppImage
```

Start it:

```bash
./eloterm-0.1.17-x86_64.AppImage
```

The AppImage updates itself when you allow update checks. Saving keys and sign-ins needs `secret-tool`; if Eloterm says
it is missing, install it (`sudo dnf install libsecret` on Fedora, `sudo pacman -S libsecret` on Arch).

If it says **AppImages require FUSE**, install FUSE 2. On Ubuntu 24.04 and later:

```bash
sudo apt install libfuse2t64
```

On older Ubuntu and on Debian:

```bash
sudo apt install libfuse2
```

On Ubuntu 24.04 and later, an AppImage may also stop with an error about the sandbox (`chrome-sandbox`), because the
system limits what downloaded programs may do. Use the .deb there: it installs the permission Eloterm needs.

## macOS

There are two builds. Check which one your Mac needs: `arm64` means Apple silicon (M1 and later), `x86_64` means
Intel.

```bash
uname -m
```

Download the one for your Mac. Apple silicon:

```bash
curl -LO https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-0.1.17-arm64.dmg
```

Intel:

```bash
curl -LO https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-0.1.17-x64.dmg
```

Check it (compare with the checksum on the releases page; use the name of the file you downloaded):

```bash
shasum -a 256 eloterm-0.1.17-arm64.dmg
```

Open the .dmg and drag **Eloterm** into **Applications**.

The first time, macOS refuses to open it because it is not signed ("Eloterm is damaged" or "cannot be opened").
Remove the download mark that causes this:

```bash
xattr -cr /Applications/Eloterm.app
```

Or open **System Settings → Privacy & Security**, find the message about Eloterm and choose **Open Anyway**. After that,
Eloterm opens normally. Until the app is signed, it cannot update itself on macOS: install a new version the same way.
To remove Eloterm, move it from Applications to the Bin.

## Windows

Download the installer from the [releases page](https://github.com/agneliox/eloterm/releases/latest)
(`eloterm-setup-0.1.17-x64.exe`), or in PowerShell:

```powershell
Invoke-WebRequest -Uri https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-setup-0.1.17-x64.exe -OutFile eloterm-setup-0.1.17-x64.exe
```

Check it (compare with the checksum on the releases page):

```powershell
Get-FileHash eloterm-setup-0.1.17-x64.exe -Algorithm SHA256
```

Run it:

```powershell
.\eloterm-setup-0.1.17-x64.exe
```

Windows SmartScreen shows **Windows protected your PC** because the installer is not signed: choose **More info**, then
**Run anyway**. The installer is for your account only and needs no administrator rights; you can choose the folder.
Eloterm updates itself when you allow update checks. To remove it: **Settings → Apps → Installed apps → Eloterm →
Uninstall**.

## After installing

- Eloterm runs your own shell (Bash, Zsh, Fish or PowerShell); nothing about it changes.
- It asks once whether to turn on **shell integration** (command history and marks) and once whether to **check for
  updates**. Nothing leaves your computer until you turn something on ([RFC 0010](rfcs/0010-security-and-privacy.md)).
- Help → **Check for Updates** works at any time.
- Upgrading from a build called Orbit Terminal: your settings, history and saved keys are moved over on the first start
  ([RFC 0001](rfcs/0001-product-vision-and-scope.md)).

## Eloterm in your own terminal

From version 0.1.3, the same `eloterm` program works in any terminal (GNOME Terminal, iTerm2, an SSH session) without
opening the window ([RFC 0013](rfcs/0013-command-line.md)). Linux and macOS for now.

Start a shell you can open from your phone (it signs in with a code if needed, and shows a QR code):

```bash
eloterm share
```

Start a session that keeps running when the terminal closes or the SSH connection drops:

```bash
eloterm new --name build
```

List the sessions, then go back to one:

```bash
eloterm ls
```

```bash
eloterm attach build
```

While attached, press Enter, then `~.` to detach (the session keeps running), `~d` to answer a device waiting for
approval, or `~?` for the list. `eloterm help` lists every command. On a server without a keychain the device token is
kept in memory until the background process stops; `eloterm login --store-token-in-file` keeps it in a file only you
can read.
