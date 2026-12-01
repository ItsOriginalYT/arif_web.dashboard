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
