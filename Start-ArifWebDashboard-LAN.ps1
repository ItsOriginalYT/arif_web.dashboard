# Requires Node.js with built-in SQLite support and Caddy 2.
[CmdletBinding(PositionalBinding = $false)]
param(
    [string]$ProjectDirectory = $PSScriptRoot,
    [ValidatePattern('^([0-9]{1,3}\.){3}[0-9]{1,3}$')]
    [string]$LanAddress,
    [string]$CaddyPath,
    [switch]$ConfigureFirewall,
    [Alias('-custom')]
    [switch]$Custom,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArguments
)

$ErrorActionPreference = 'Stop'
$repository = 'https://github.com/ItsOriginalYT/arif_web.dashboard.git'
$branch = 'default'

function Read-ReleaseVersion([string]$Contents) {
    $values = @{}
    foreach ($raw in ($Contents -split '\r?\n')) {
        $line = $raw.Trim().TrimStart([char]0xFEFF)
        if (!$line -or $line.StartsWith('#')) { continue }
        if ($line -notmatch '^(version|force-update|always_update):\s*(\d+|true|false)\s*(?:#.*)?$') {
            throw 'Invalid version.yml. Use an integer version and a true/false force-update value.'
        }
        $key = $Matches[1]
        $value = $Matches[2]
        if ($values.ContainsKey($key)) { throw "Duplicate $key in version.yml." }
        if ($key -eq 'version') {
            $number = 0L
            if (![long]::TryParse($value, [ref]$number)) { throw 'version must be a nonnegative integer.' }
            $values[$key] = $number
        }
        else {
            if ($value -notin @('true', 'false')) { throw "$key must be true or false." }
            $values[$key] = $value -eq 'true'
        }
    }
    if (!$values.ContainsKey('version')) { throw 'version.yml must include version.' }
    $force = $values['always_update'] -eq $true
    if ($values.ContainsKey('force-update')) { $force = $values['force-update'] }
    return [pscustomobject]@{ Version = $values['version']; Force = $force }
}

function Update-Project([bool]$Requested) {
    $versionPath = Join-Path $ProjectDirectory 'version.yml'
    $shouldUpdate = $Requested
    if (!$Custom) {
        $remoteUrl = "https://raw.githubusercontent.com/ItsOriginalYT/arif_web.dashboard/$branch/version.yml"
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $remoteUrl -TimeoutSec 30 -Headers @{ 'Cache-Control' = 'no-cache' }
            $remote = Read-ReleaseVersion $response.Content
            $local = $null
            if (Test-Path -LiteralPath $versionPath -PathType Leaf) {
                $local = Read-ReleaseVersion (Get-Content -LiteralPath $versionPath -Raw)
            }
            $shouldUpdate = !$local -or $local.Version -lt $remote.Version -or $remote.Force
        }
        catch {
            throw "Could not check version.yml. $($_.Exception.Message)"
        }
    }
    if (!$shouldUpdate) { Write-Host 'Using the installed dashboard files.'; return }
    if (Test-Path -LiteralPath (Join-Path $ProjectDirectory '.git')) {
        $git = (Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        if (!$git) { throw 'This folder is a Git checkout. Install Git for Windows to update it.' }
        $origin = & $git -C $ProjectDirectory config --local --get remote.origin.url
        if ($LASTEXITCODE -ne 0 -or ($origin -replace '\.git/?$|/$', '') -ne ($repository -replace '\.git$', '')) {
            throw 'The destination Git checkout has a different origin.'
        }
        $currentBranch = & $git -C $ProjectDirectory branch --show-current
        if ($LASTEXITCODE -ne 0 -or $currentBranch -ne $branch) { throw "The checkout must be on '$branch'." }
        & $git -C $ProjectDirectory pull --ff-only origin $branch
        if ($LASTEXITCODE -ne 0) { throw 'Git could not update the checkout. Review its error above.' }
        return
    }
    $stage = Join-Path ([IO.Path]::GetTempPath()) ('arif-download-' + [guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    try {
        $archive = Join-Path $stage 'release.zip'
        Write-Host "Downloading Arif WebDashboard to $ProjectDirectory ..."
        Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/ItsOriginalYT/arif_web.dashboard/zip/refs/heads/$branch" -OutFile $archive -TimeoutSec 180
        Expand-Archive -LiteralPath $archive -DestinationPath $stage
        $source = Join-Path $stage "arif_web.dashboard-$branch"
        if (!(Test-Path -LiteralPath (Join-Path $source 'server.mjs') -PathType Leaf)) { throw 'The downloaded project is incomplete.' }
        $downloaded = Read-ReleaseVersion (Get-Content -LiteralPath (Join-Path $source 'version.yml') -Raw)
        if (!$Custom -and $downloaded.Version -lt $remote.Version) { throw 'The download is older than the version check. Run the launcher again.' }
        $files = @(Get-ChildItem -LiteralPath $source -File -Recurse -Force)
        # Deployment data belongs to the installation, including when a remote file has the same name.
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($source.Length + 1)
            if ($relative -ne '.env.example' -and $relative -match '(^|[\\/])(\.git|data|private|secrets|uploads|user-data|backups|certs|certificates)([\\/]|$)|(^|[\\/])(\.env($|\.)|config\.yaml$|dashboard\.toml$)|\.(sqlite|sqlite3|db|pem|key|pfx)([-.]|$)') {
                throw "The download contains a private installation path: $relative"
            }
        }
        [IO.Directory]::CreateDirectory($ProjectDirectory) | Out-Null
        foreach ($file in $files | Where-Object { $_.FullName -ne (Join-Path $source 'version.yml') }) {
            $relative = $file.FullName.Substring($source.Length + 1)
            $target = Join-Path $ProjectDirectory $relative
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
            Copy-Item -LiteralPath $file.FullName -Destination $target -Force
        }
        Copy-Item -LiteralPath (Join-Path $source 'version.yml') -Destination $versionPath -Force
    }
    finally {
        $resolved = (Resolve-Path -LiteralPath $stage).Path
        if ($resolved -ne $stage -or [IO.Path]::GetDirectoryName($resolved) -ne [IO.Path]::GetTempPath().TrimEnd('\')) {
            throw 'Unexpected temporary download directory.'
        }
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}

function Get-LanSettings {
    $lan = [pscustomobject]@{ address = '192.168.100.63'; port = 8765; backend_port = 8766 }
    if (Test-Path -LiteralPath (Join-Path $ProjectDirectory 'settings-file.mjs') -PathType Leaf) {
        Push-Location -LiteralPath $ProjectDirectory
        try {
            $nodeOptions = @()
            if (Test-Path -LiteralPath '.env' -PathType Leaf) { $nodeOptions += '--env-file=.env' }
            $result = & $node @nodeOptions --disable-warning=ExperimentalWarning server.mjs lan-settings
            if ($LASTEXITCODE -ne 0) { throw 'Could not read the LAN settings. Review the configuration error above.' }
            $lan = $result | ConvertFrom-Json
        }
        finally { Pop-Location }
    }
    elseif ($env:ADAM_CONFIG -or (Test-Path -LiteralPath (Join-Path $ProjectDirectory 'config.yaml') -PathType Leaf) -or
        (Test-Path -LiteralPath (Join-Path $ProjectDirectory 'dashboard.toml') -PathType Leaf)) {
        throw 'Update the dashboard checkout before configuring the firewall from a config file.'
    }
    if ($LanAddress) { $lan.address = $LanAddress }
    if (!(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $lan.address -ErrorAction SilentlyContinue)) {
        if ($LanAddress -or $ConfigureFirewall) {
            throw "This computer does not have IP address $($lan.address). Check its address with ipconfig."
        }
        Write-Host "Configured address $($lan.address) is unavailable here. Using 127.0.0.1 for testing on this computer."
        $lan.address = '127.0.0.1'
    }
    return $lan
}

try {
    foreach ($argument in $ExtraArguments) {
        if ($argument -in @('.custom', '/custom', '--custom', '-custom')) { $Custom = $true }
        else { throw "Unknown argument: $argument" }
    }
    $download = $false
    if ($Custom) {
        $chosen = Read-Host "Dashboard folder (Enter for $ProjectDirectory)"
        if ($chosen.Trim()) { $ProjectDirectory = $chosen.Trim().Trim('"') }
        $answer = Read-Host 'Download/update the repository before starting? [y/N]'
        $download = $answer.Trim() -in @('y', 'yes')
    }
    $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (!$node) { throw 'Install Node.js, then reopen PowerShell.' }
    $ProjectDirectory = [IO.Path]::GetFullPath($ProjectDirectory)
    if ($ConfigureFirewall) {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = [Security.Principal.WindowsPrincipal]::new($identity)
        if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
            throw 'Run -ConfigureFirewall once from Administrator PowerShell.'
        }
        $lan = Get-LanSettings
        $ruleName = "ArifWebDashboard-LAN-$($lan.address)"
        if ($lan.port -ne 8765) { $ruleName += "-$($lan.port)" }
        if (!(Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue)) {
            New-NetFirewallRule -Name $ruleName -DisplayName 'Arif WebDashboard LAN HTTPS' `
                -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $lan.address `
                -LocalPort $lan.port -RemoteAddress LocalSubnet -Profile Private | Out-Null
        }
        Write-Host 'Firewall rule ready for the local subnet on the Private network profile.'
        Write-Host 'Run this launcher again without -ConfigureFirewall in a normal PowerShell window.'
        return
    }

    $driveRoot = [IO.Path]::GetPathRoot($ProjectDirectory)
    if (!(Test-Path -LiteralPath $driveRoot -PathType Container)) {
        throw "The destination drive $driveRoot is unavailable."
    }
    Update-Project $download
    if (!(Test-Path -LiteralPath (Join-Path $ProjectDirectory 'server.mjs') -PathType Leaf)) {
        throw 'The selected folder has no dashboard installation. Run custom mode and choose to download it.'
    }

    $lan = Get-LanSettings
    if (!$CaddyPath) { $CaddyPath = $lan.caddy_path }
    if (!$CaddyPath) {
        foreach ($candidate in @((Join-Path $ProjectDirectory 'caddy.exe'), (Join-Path $ProjectDirectory 'caddy_windows_amd64.exe'), (Join-Path $PSScriptRoot 'caddy.exe'))) {
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $CaddyPath = $candidate; break }
        }
        if (!$CaddyPath) { $CaddyPath = (Get-Command caddy.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
    }
    if (!$CaddyPath -or !(Test-Path -LiteralPath $CaddyPath -PathType Leaf)) {
        throw 'Put the official Windows caddy.exe beside this launcher, set lan.caddy_path, or supply -CaddyPath.'
    }
    $CaddyPath = (Resolve-Path -LiteralPath $CaddyPath).Path
    $origin = "https://$($lan.address):$($lan.port)"
    if ($lan.port -eq 443) { $origin = "https://$($lan.address)" }
    $caddyData = Join-Path $env:LOCALAPPDATA 'ArifWebDashboard'
    if ($lan.caddy_data_directory) { $caddyData = $lan.caddy_data_directory }
    $launchSettings = @{
        ADAM_TRANSPORT = 'proxy'
        ADAM_HOST = '127.0.0.1'
        ADAM_PORT = [string]$lan.backend_port
        ADAM_PUBLIC_ORIGIN = $origin
        XDG_DATA_HOME = $caddyData
    }
    $previous = @{}
    $proxy = $null
    $configFile = $null
    Push-Location -LiteralPath $ProjectDirectory
    try {
        foreach ($name in $launchSettings.Keys) {
            $previous[$name] = [Environment]::GetEnvironmentVariable($name)
            [Environment]::SetEnvironmentVariable($name, $launchSettings[$name])
        }
        $nodeOptions = @()
        if (Test-Path -LiteralPath '.env' -PathType Leaf) { $nodeOptions += '--env-file=.env' }

        $state = & $node @nodeOptions --disable-warning=ExperimentalWarning server.mjs account-status
        if ($LASTEXITCODE -ne 0 -or $state -notin @('ready', 'setup')) {
            throw 'The dashboard database could not be checked. Review the error above.'
        }
        if ($state -eq 'setup') {
            $temporary = Read-Host 'Enter the temporary Administrator password' -AsSecureString
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($temporary)
            $previousEncoding = $OutputEncoding
            try {
                $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
                [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) | & $node @nodeOptions server.mjs bootstrap
                if ($LASTEXITCODE -ne 0) { throw 'Administrator setup failed. Review the error above.' }
            }
            finally {
                $OutputEncoding = $previousEncoding
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
                $temporary.Dispose()
            }
        }

        # Use separate Caddy storage so an existing installation keeps its configuration.
        [IO.Directory]::CreateDirectory($caddyData) | Out-Null
        $logFile = Join-Path $caddyData "caddy-$PID.log"
        $configFile = [IO.Path]::GetTempFileName()
        @"
{
    admin off
    persist_config off
    auto_https disable_redirects
    skip_install_trust
    default_sni $($lan.address)
    servers {
        protocols h1 h2
    }
}

$origin {
    bind $($lan.address)
    tls internal
    reverse_proxy 127.0.0.1:$($lan.backend_port)
}
"@ | Set-Content -LiteralPath $configFile -Encoding Ascii
        $arguments = @('run', '--config', ('"{0}"' -f $configFile), '--adapter', 'caddyfile')
        $proxy = Start-Process -FilePath $CaddyPath -ArgumentList $arguments -WindowStyle Hidden `
            -RedirectStandardError $logFile -PassThru
        if ($proxy.WaitForExit(1000)) {
            Get-Content -LiteralPath $logFile -Tail 20 | Write-Host
            throw "Caddy stopped during startup. See $logFile"
        }
        $rootCert = Join-Path $caddyData 'caddy\pki\authorities\local\root.crt'
        Write-Host "LAN dashboard: $origin"
        Write-Host "Public root certificate to trust on client devices: $rootCert"
        Write-Host 'Press Ctrl+C to stop the dashboard and its proxy.'
        & $node @nodeOptions server.mjs
        if ($LASTEXITCODE -ne 0) { throw "Arif WebDashboard exited with code $LASTEXITCODE." }
    }
    finally {
        if ($proxy -and !$proxy.HasExited) {
            $proxy.Kill()
            $proxy.WaitForExit(3000) | Out-Null
        }
        foreach ($name in $previous.Keys) {
            [Environment]::SetEnvironmentVariable($name, $previous[$name])
        }
        if ($configFile) { Remove-Item -LiteralPath $configFile -Force -ErrorAction SilentlyContinue }
        Pop-Location
    }
}
catch {
    Write-Error -Message $_.Exception.Message -ErrorAction Continue
    exit 1
}
