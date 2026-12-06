# The development and maintenance of this project is paused.
As you can see, this project is currently archived. This shows that this project is currently paused and may be discontinued. This project will only be unarchived in the resuming of the project.

# This is a vibe coded project.
As I do not know how to fully code (only partially), this project was made mostly with generative AI (ChatGPT 6.1).

This project is also NOT for public usage. This is just a personal project.

# TAKE NOTE!
The files in this repository is the source code for the website/webdashboard.
To host the website on your computer, download the PS1 launcher script.
It will automagically download, update and manage the files for the website and will start hosting until the script/window/session is terminated.

**The script will download/update the files where it is placed in. Start the file with --custom or -custom or .custom if you want to specify the directory.
You will only be able to specify the directory in the console.**

# Arif WebDashboard

Self-hosted historical telemetry, simulated and authorized live telemetry, private chat, personal settings, and administration for ADAM-SERVER-1. One Node.js process serves the UI and API. SQLite stores accounts, chat attachments, configuration revisions, profiles, and the audit log.

Repository ID `arif_web.dashboard`. The dashboard uses HTML, CSS and JavaScript in the browser, Node.js for the server and automated tests, OpenF1 for telemetry, and optional Caddy for HTTPS.

## Start on Windows

1. Install 64-bit Node.js 24.11 or newer, copy this folder to a local drive on ADAM-SERVER-1, and open PowerShell in that folder. The app uses Node's built-in SQLite and needs no package install. [Node.js downloads](https://nodejs.org/en/download)
2. Run the bootstrap script and enter the temporary Administrator password from your specification at the hidden prompt. It creates one `Administrator` account, stores a salted scrypt hash, and requires password rotation at first sign-in. Run it once per database.
3. Start the app and open [the local dashboard](http://127.0.0.1:8765/) on the host. Sign in as `Administrator` and change the temporary password before opening LAN access. Create other accounts under **Administration → Users**.

~~~powershell
.\bootstrap.ps1
node server.mjs
~~~

If script execution is restricted, you can run the equivalent commands directly in PowerShell.

~~~powershell
$initial = Read-Host 'Temporary Administrator password' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($initial)
try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) | node server.mjs bootstrap }
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $initial.Dispose()
}
~~~

Start the app from the same directory as bootstrap, or set `ADAM_DATA` to the same absolute path for both commands. For unattended startup on Windows, use a dedicated low-privilege account and a startup task that runs `node server.mjs` with this folder as its working directory. Restrict the data directory and TLS key to the service account and backup operators.

## Configure with YAML

Copy [config.example.yaml](config.example.yaml) to `config.yaml` in the project folder. The template lists the current defaults. Edit the values you want to change. Use single quotes for Windows paths. Relative paths in the file are relative to the file itself.

~~~powershell
Copy-Item config.example.yaml config.yaml
notepad config.yaml
node --env-file-if-exists=.env server.mjs check-config
~~~

- `server` sets the host, port, transport, HTTPS origin, data directory, and certificate paths. Existing process environment variables and values loaded from `.env` take precedence.
- `lan` sets the Windows launcher's IPv4 address, HTTPS port, loopback backend port, and optional Caddy paths. Stop and rerun the launcher after changing those settings. If you use the launcher's firewall rule, rerun `-ConfigureFirewall` for the new address or port.
- `dashboard` controls the site name, enabled services, live mode, per-file attachment limit, TEST duration, and HTTPS requirements. On startup, new or changed settings are applied as a versioned update. Admin changes continue to work between file edits. Removing a key leaves its last active value in the database.
- `openf1` names the environment variables that supply provider credentials. Store their values in the service environment or the ignored `.env` file. For direct startup with `.env`, use `node --env-file=.env server.mjs` and use the same option for bootstrap.
- `ui` configures default theme, speed units, replay speed, polling, and chart sampling. Users can save their own preferences.
- `limits` configures password length, session expiry, request and upload limits, chat quota, OpenF1 request limits, and diagnostic log sizes. Match OpenF1 request limits to your plan.

Restart the app to load edits. The YAML file uses top-level sections and indented one-line values. Set `ADAM_CONFIG` to load a different `.yaml`, `.yml`, or `.toml` file. Accounts, password hashes, chat data, and version history live in the database.

Existing `dashboard.toml` files are used when `config.yaml` is absent. To carry your current settings into YAML, run `node server.mjs migrate-config` in the project folder. This creates `config.yaml` with your existing settings and refuses to overwrite one already there.

## Network and transport

| Mode | Listener | Browser URL |
| --- | --- | --- |
| `local` (default) | Loopback HTTP on `127.0.0.1:8765` | `http://127.0.0.1:8765` |
| `tls` | Node serves HTTPS on the selected interface and port | `ADAM_PUBLIC_ORIGIN` |
| `proxy` | Loopback HTTP behind an HTTPS reverse proxy on the same machine | `ADAM_PUBLIC_ORIGIN` |

`ADAM_PORT` defaults to `8765` and `ADAM_HOST` defaults to `127.0.0.1`. In TLS or proxy mode, give `ADAM_PUBLIC_ORIGIN` the exact HTTPS URL origin the browser uses, with its nonstandard port if applicable and without a trailing slash. In **Administration → Configuration**, each service can inherit the server transport or require HTTPS. Browser chat uses HTTPS over TCP on the LAN and remotely, with short polling for new messages. OpenF1 requests use HTTPS from the server.

### LAN with direct HTTPS

Use a PEM certificate chain and private key for the DNS name or IP clients will use. Install the issuing CA on LAN clients if your certificate comes from a private CA. Point LAN DNS at ADAM-SERVER-1 and allow inbound TCP 8765 on the Windows Private network profile for the local subnet.

~~~powershell
$env:ADAM_TRANSPORT = 'tls'
$env:ADAM_HOST = '0.0.0.0'
$env:ADAM_PUBLIC_ORIGIN = 'https://adam-server-1:8765'
$env:ADAM_TLS_CERT = 'C:\Dashboard-TLS\fullchain.pem'
$env:ADAM_TLS_KEY = 'C:\Dashboard-TLS\privkey.pem'
node server.mjs
~~~

### LAN launcher for Windows

Save [the LAN launcher](Start-ArifWebDashboard-LAN.ps1) in the folder where you want the dashboard installed. It checks GitHub's `default` branch and downloads the repository if local `version.yml` is missing, its integer `version` is smaller, or the remote `force-update` flag is true. The legacy remote `always_update` flag also works; `force-update` takes precedence when both are present. The local force flag never triggers an update.

The launcher asks before installing missing prerequisites. For Node.js, it downloads the latest LTS Windows installer from nodejs.org, checks its SHA-256 checksum, opens the setup window, then continues after setup. Git is needed only to update an existing Git checkout; the launcher offers installation through WinGet or the official Git for Windows installer when WinGet is unavailable. Declining or cancelling a required installation stops the launcher. [Node.js downloads](https://nodejs.org/en/download) · [Git for Windows](https://git-scm.com/install/windows)

The launcher uses `git pull --ff-only` for Git checkouts and downloads an archive for other installations. Local configuration, accounts and chat data stay in their installation paths. It uses `caddy_windows_amd64.exe` from the repository. If Caddy is missing, it asks to download that bundled file again and checks it against GitHub's file checksum. Caddy can also be supplied via `lan.caddy_path`, `-CaddyPath`, or `caddy.exe`. [Caddy installation](https://caddyserver.com/docs/install#static-binaries)

~~~powershell
.\Start-ArifWebDashboard-LAN.ps1
~~~

Use `-custom`, `--custom`, `.custom`, or `/custom` after the script name to choose a folder and decide whether to download/update before starting. Choosing no starts the existing installation and skips the remote version check.

~~~powershell
.\Start-ArifWebDashboard-LAN.ps1 -custom
~~~

On a computer that lacks the configured LAN address, the launcher uses `https://127.0.0.1:8765/` for local testing. To serve other devices on that computer's network, supply its actual IPv4 address with `-LanAddress`. Keep the launcher open while the dashboard is running.

If the firewall blocks LAN access, run `.\Start-ArifWebDashboard-LAN.ps1 -ConfigureFirewall` once in Administrator PowerShell. It allows TCP 8765 from the local subnet on the Private network profile. Run the launcher normally afterward. On each client device, trust the public root certificate printed by the launcher before signing in. [Caddy local HTTPS](https://caddyserver.com/docs/automatic-https#local-https)

### Caddy and Playit Premium

For an HTTPS reverse proxy, start Node in `proxy` mode behind Caddy. Caddy preserves the original host and sets the forwarded HTTPS protocol. Keep the Node port on loopback and route Playit to Caddy. Playit's HTTPS tunnel requires Premium and terminates TLS on your server through Caddy. Create the tunnel using the Playit guide, then substitute your chosen hostname in [the Caddy template](Caddyfile.example). [Playit HTTPS tunnel setup](https://playit.gg/support/https-tunnel/) · [Caddy reverse proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

~~~powershell
$env:ADAM_TRANSPORT = 'proxy'
$env:ADAM_HOST = '127.0.0.1'
$env:ADAM_PUBLIC_ORIGIN = 'https://your-dashboard.playit.plus'
node server.mjs
~~~

~~~caddyfile
your-dashboard.playit.plus {
    reverse_proxy 127.0.0.1:8765
}
~~~

This app uses one canonical origin per instance. Open the same HTTPS hostname on the LAN and remotely once the tunnel is active. For a LAN-only Caddy deployment, use your LAN hostname in both places and add `tls internal` to the Caddy block. Trust Caddy's local CA on the LAN clients. [Caddy TLS options](https://caddyserver.com/docs/caddyfile/directives/tls)

## Telemetry

**Historical** uses the free OpenF1 archive from 2023 onward. Choose a completed session, driver and lap, load telemetry, then play or seek at 0.5×, 1×, 2× or 4×. Choose **All Drivers** to compare traces and readings at the same elapsed time from each driver's selected lap start. Choose **All Laps** to replay on the shared session clock. Full-session replay keeps roughly one sample per second per driver and can take a few minutes to load within OpenF1's free request limits. For sessions lacking usable lap times, the dashboard offers the opening two-minute window. [OpenF1 API reference](https://openf1.org/docs/)

**Live** starts in clearly labeled simulation mode. To enable real data, obtain authorized OpenF1 Sponsor access and provide the provider credentials in the environment of the service account. For an interactive Windows run, enter the credentials at the prompts below. For an unattended run, inject both values from your service account's secret store.

~~~powershell
$env:OPENF1_USERNAME = Read-Host 'OpenF1 username'
$providerPassword = Read-Host 'OpenF1 password' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($providerPassword)
try {
    $env:OPENF1_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    node server.mjs
}
finally {
    Remove-Item Env:OPENF1_PASSWORD, Env:OPENF1_USERNAME -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $providerPassword.Dispose()
}
~~~

In **Administration → Configuration**, select **Authorized OpenF1**, test the draft and apply it when ready. The server exchanges the account credentials for a token and uses authenticated REST polling. The live page shows waiting or unavailable when no fresh samples arrive. During the next authorized race, verify that the correct session and drivers appear, timestamps advance, and switching driver updates the trace.

OpenF1 describes its community and Sponsor tiers as personal-use access, intended for education, research and non-commercial fan engagement. Contact OpenF1 about licensing before public redistribution, commercial use, or another use outside those terms, and obtain any applicable rights. OpenF1 is independent of Formula 1. [OpenF1 access and usage terms](https://openf1.org/) · [Provider authentication](https://openf1.org/auth.html)

## Administration and private chat

**Save draft** stages edits. **TEST** previews the saved settings in the initiating browser session for 15 seconds by default, with an early stop button. The server checks the deadline on each request. **APPLY** asks for two separate confirmations tied to the draft revision and publishes a new immutable version for everyone. **REVERT** copies the active version to the draft. **REWIND** makes the parent version active while retaining the full version records. **RESET** asks twice, then copies the configured defaults into the draft.

The console runs application commands such as `help`, `system info`, `users list` and `system configuration show`. `sys cfg def ovr` replaces the RESET defaults with the saved draft. `sys cfg sets create RaceDay` saves the draft as a named profile. Use `sys cfg sets load RaceDay` to stage that profile. Account commands open the corresponding management forms, including masked password entry. Account and configuration mutations appear in the audit log.

Chat messages and attachment downloads are restricted to the participants. Attachments default to 8 MiB each and 128 MiB total per sender. Messages and files are stored in SQLite in readable form for the server operator. HTTPS protects them in transit. Deleting an account removes that account and its conversations from both sides.

### Application controls and debug

The admin console supports `restart` and `stop`. Enter `restart confirm` or `stop confirm` in the same signed-in session within 60 seconds. Restart reloads the application on the same address. After stop, start it again from Windows with the launcher.

`debug on` shows recent HTTP methods, route names, response statuses, and timings for your admin session. `debug off` clears the view and stops collecting. Request bodies, headers, query strings, and resource IDs are excluded.

## Tests, backup and migration

~~~powershell
npm test
~~~

The tests use temporary SQLite databases and sample live-provider responses. They cover login and first-use password changes, permissions, attachment access and size limits, HTTPS proxy validation, account settings, historical and live provider routes, configuration isolation and expiry, and version changes.

After installation, test chat from two devices on the LAN. Sign in as different accounts, send a message and a small file in both directions, and verify that a third account cannot open the file. Repeat over Playit from a device on another network after remote access and licensing are in place.

For Windows Server 2022 or Ubuntu 24.04 LTS, install Node.js 24.11 or newer on the new host, stop the old service, and copy the application and the entire `ADAM_DATA` directory together, including any SQLite sidecar files. Keep backup copies of the data directory private. Provide TLS keys and OpenF1 credentials separately on the new server, then run `node server.mjs` from the application directory. On Ubuntu, launch it under a dedicated systemd service account. Existing accounts, files and version history come from the migrated database, so keep the copied path as `ADAM_DATA` and start it directly.
