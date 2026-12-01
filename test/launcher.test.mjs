import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

test('Windows launcher version rules, archive install and custom switches', { skip: process.platform !== 'win32' }, () => {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
$launcher = Join-Path (Get-Location).Path 'Start-ArifWebDashboard-LAN.ps1'
$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($launcher, [ref]$tokens, [ref]$errors)
if ($errors) { throw $errors[0] }
foreach ($name in @('Read-ReleaseVersion', 'Update-Project')) {
    $functionAst = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
    . ([scriptblock]::Create($functionAst.Extent.Text))
}
function Assert($condition, $message) { if (!$condition) { throw $message } }
$root = Join-Path ([IO.Path]::GetTempPath()) ('arif-launcher-test-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($root) | Out-Null
$branch = 'default'
$repository = 'https://github.com/ItsOriginalYT/arif_web.dashboard.git'
$ProjectDirectory = Join-Path $root 'installed'
$payload = Join-Path $root 'arif_web.dashboard-default'
[IO.Directory]::CreateDirectory($payload) | Out-Null
'fixture' | Set-Content -LiteralPath (Join-Path $payload 'server.mjs')
'template' | Set-Content -LiteralPath (Join-Path $payload '.env.example')
$zip = Join-Path $root 'source.zip'
$script:downloads = 0
function Invoke-WebRequest {
    param($Uri, $OutFile, [switch]$UseBasicParsing, $TimeoutSec, $Headers)
    if ($OutFile) { $script:downloads++; Copy-Item -LiteralPath $zip -Destination $OutFile }
    else { [pscustomobject]@{ Content = $script:remoteContent } }
}
function Release($text) {
    $script:remoteContent = $text
    $text | Set-Content -LiteralPath (Join-Path $payload 'version.yml')
    Compress-Archive -LiteralPath $payload -DestinationPath $zip -Force
}
try {
    $Custom = $false
    Release "version: 14§nforce-update: false"
    Update-Project $false
    Assert ($script:downloads -eq 1) 'Missing local version must install'
    Assert (Test-Path -LiteralPath (Join-Path $ProjectDirectory 'server.mjs')) 'Archive missing server'
    'private data' | Set-Content -LiteralPath (Join-Path $ProjectDirectory 'config.yaml')
    Update-Project $false
    Assert ($script:downloads -eq 1) 'Equal versions must skip'
    "version: 15§nforce-update: true" | Set-Content -LiteralPath (Join-Path $ProjectDirectory 'version.yml')
    Update-Project $false
    Assert ($script:downloads -eq 1) 'Newer local version or local force flag must skip'
    "version: 13" | Set-Content -LiteralPath (Join-Path $ProjectDirectory 'version.yml')
    Update-Project $false
    Assert ($script:downloads -eq 2) 'Older local version must update'
    Release "version: 14§nforce-update: true"
    Update-Project $false
    Assert ($script:downloads -eq 3) 'Remote force flag must update'
    Assert ((Get-Content -LiteralPath (Join-Path $ProjectDirectory 'config.yaml') -Raw).Trim() -eq 'private data') 'Configuration overwritten'
    Release "version: 14§nalways_update: true"
    Update-Project $false
    Assert ($script:downloads -eq 4) 'Legacy remote flag must update'
    Release "version: 14§nalways_update: true§nforce-update: false"
    Update-Project $false
    Assert ($script:downloads -eq 4) 'Explicit force-update takes precedence'
    $Custom = $true
    Update-Project $false
    Assert ($script:downloads -eq 4) 'Custom no must skip'
    Update-Project $true
    Assert ($script:downloads -eq 5) 'Custom yes must download'
    $bindingTest = Join-Path $root 'arguments.ps1'
    "[CmdletBinding(PositionalBinding = §$false)]§n" + $ast.ParamBlock.Extent.Text + "§n@{ Custom = [bool]§$Custom; ExtraArguments = §$ExtraArguments } | ConvertTo-Json -Compress" |
        Set-Content -LiteralPath $bindingTest
    foreach ($flag in @('-custom', '--custom', '.custom', '/custom')) {
        $bound = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $bindingTest $flag) | ConvertFrom-Json
        Assert ($bound.Custom -or $flag -in $bound.ExtraArguments) "Custom switch failed: $flag"
    }
    'Version rules, archive updates, configuration preservation and all custom switches passed.'
}
finally {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -ne $root -or [IO.Path]::GetDirectoryName($resolved) -ne [IO.Path]::GetTempPath().TrimEnd('\')) { throw 'Unexpected test folder' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
`.replaceAll('§', String.fromCharCode(96));
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  });
  assert.match(output, /all custom switches passed/);
});

test('missing prerequisite prompts, installer completion, cancellation and checksums', { skip: process.platform !== 'win32' }, () => {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$InformationPreference = 'SilentlyContinue'
$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path (Get-Location).Path 'Start-ArifWebDashboard-LAN.ps1'), [ref]$tokens, [ref]$errors)
foreach ($name in @('Confirm-Install','Ensure-Dependency','Get-InstallerHash','Install-Node','Install-Git','Install-BundledCaddy')) {
    $functionAst = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
    . ([scriptblock]::Create($functionAst.Extent.Text))
}
function Assert($condition, $message) { if (!$condition) { throw $message } }
$ProjectDirectory = Join-Path ([IO.Path]::GetTempPath()) ('arif-prereq-test-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($ProjectDirectory) | Out-Null
$branch = 'default'
$bytes = [byte[]]@(1, 2, 3, 4)
$sha = [Security.Cryptography.SHA256]::Create()
try { $expected = ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant() }
finally { $sha.Dispose() }
$script:answer = 'yes'
$script:prompts = 0
$script:setups = 0
$script:exitCode = 0
$script:nodeFound = $true
$script:gitFound = $false
$script:corrupt = $false
function Read-Host { param($Prompt); $script:prompts++; return $script:answer }
function Find-Dependency {
    param($Executable)
    if ($Executable -eq 'node.exe' -and $script:nodeFound) { return 'fixture-node.exe' }
    if ($Executable -eq 'git.exe' -and $script:gitFound) { return 'fixture-git.exe' }
    return $null
}
function Invoke-RestMethod {
    param($Uri,$TimeoutSec)
    if ($Uri -like '*nodejs.org*') { return @([pscustomobject]@{ version='v26.14.0'; lts='Fixture'; files=@('win-x64-msi','win-arm64-msi') }) }
    if ($Uri -like '*git-for-windows*') {
        return [pscustomobject]@{ assets=@(
            [pscustomobject]@{name='Git-2.56.1.2-64-bit.exe';digest="sha256:$expected";browser_download_url='https://github.com/fixture.exe'},
            [pscustomobject]@{name='Git-2.56.1.2-arm64.exe';digest="sha256:$expected";browser_download_url='https://github.com/fixture.exe'}) }
    }
    $gitSha = [Security.Cryptography.SHA1]::Create()
    try {
        $data = [Text.Encoding]::ASCII.GetBytes("blob 4" + [char]0) + $bytes
        $digest = ([BitConverter]::ToString($gitSha.ComputeHash($data)) -replace '-', '').ToLowerInvariant()
        return [pscustomobject]@{ sha=$digest }
    }
    finally { $gitSha.Dispose() }
}
function Invoke-WebRequest {
    param($Uri,$OutFile,[switch]$UseBasicParsing,$TimeoutSec)
    if ($OutFile) {
        $data = $bytes
        if ($script:corrupt) { $data = [byte[]]@(9, 9) }
        [IO.File]::WriteAllBytes($OutFile, $data)
    }
    else { return [pscustomobject]@{Content="$expected  node-v26.14.0-x64.msi§n$expected  node-v26.14.0-arm64.msi"} }
}
function Start-Process {
    param($FilePath,$ArgumentList,[switch]$Wait,[switch]$PassThru)
    $script:setups++
    if ($script:exitCode -eq 0) { $script:nodeFound = $true; $script:gitFound = $true }
    return [pscustomobject]@{ ExitCode = $script:exitCode }
}
try {
    Assert ((Ensure-Dependency 'node.exe' 'Node.js') -eq 'fixture-node.exe') 'Existing Node must be reused'
    Assert ($script:prompts -eq 0) 'Existing Node must not prompt'
    $script:nodeFound = $false
    $script:answer = 'no'
    $failed = $false
    try { Ensure-Dependency 'node.exe' 'Node.js' | Out-Null } catch { $failed = $_ -match 'declined' }
    Assert $failed 'Declining Node must stop'
    Assert ($script:setups -eq 0) 'Declining must not install'
    $script:answer = 'yes'
    Assert ((Ensure-Dependency 'node.exe' 'Node.js') -eq 'fixture-node.exe') 'Installed Node must be found without reopening PowerShell'
    Assert ($script:setups -eq 1) 'Node installer must run once'
    $script:nodeFound = $false
    $script:exitCode = 1602
    $failed = $false
    try { Ensure-Dependency 'node.exe' 'Node.js' | Out-Null } catch { $failed = $_ -match 'cancelled or failed' }
    Assert $failed 'Cancelled MSI must stop'
    $script:exitCode = 0
    $script:corrupt = $true
    $attempts = $script:setups
    $failed = $false
    try { Install-Node } catch { $failed = $_ -match 'checksum did not match' }
    Assert $failed 'Bad Node checksum must stop'
    Assert ($script:setups -eq $attempts) 'Bad checksum must not execute installer'
    $script:corrupt = $false
    Assert ((Ensure-Dependency 'git.exe' 'Git for Windows' 'Git.Git') -eq 'fixture-git.exe') 'Git installer fallback must work without WinGet'
    $restored = Install-BundledCaddy
    Assert (Test-Path -LiteralPath $restored) 'Caddy must be restored'
    $script:corrupt = $true
    $failed = $false
    try { Install-BundledCaddy } catch { $failed = $_ -match 'checksum did not match' }
    Assert $failed 'Bad Caddy checksum must stop'
    Assert ((Get-Item -LiteralPath $restored).Length -eq 4) 'Bad download must preserve existing Caddy'
    'Prerequisite tests passed.'
}
finally {
    $resolved = (Resolve-Path -LiteralPath $ProjectDirectory).Path
    if ($resolved -ne $ProjectDirectory -or [IO.Path]::GetDirectoryName($resolved) -ne [IO.Path]::GetTempPath().TrimEnd('\')) { throw 'Unexpected test folder' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
`.replaceAll('§', String.fromCharCode(96));
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  });
  assert.match(output, /Prerequisite tests passed/);
});
